// Prueba de extremo a extremo del flujo obligatorio de la demo (tarea 7.3, Req. 18.5 y 18.10),
// por HTTP contra el servidor local real (`apoyo/servidor.ts`: `@hono/node-server` + `createApp`
// + RepositorioDynamo + Identidad_Local) sobre DynamoDB Local sembrado con el Demo_Seed.
//
// Es un solo caso secuencial: cada paso usa lo que dejó el anterior (el evento publicado, la
// reserva, la marca), así se puede ejecutar solo con `-t R18.10` sin depender del orden.
//
// Mis reservas y Mis eventos leen GSI2, que es eventualmente consistente: esos GET se repiten con
// `esperarHasta` (plazo de 5 s). Las fichas y el panel usan lecturas consistentes y no se repiten,
// ni tampoco ningún POST o PUT.
//
// Requiere `npm run local:db`. Tabla de nombre único que se borra al final; contraseña generada.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { GetCommand } from '@aws-sdk/lib-dynamodb';
import { clave } from '@pasate/api/items';
import { partesLocales, sumarConteos, type ConteosEvento } from '@pasate/core';
import { ID_CLUB, ID_CUENTA, ID_EVENTO } from '../datos-demo';
import { ESPERA_GSI2, esperarHasta } from './apoyo/esperar';
import { levantarServidorPrueba, type RespuestaPrueba, type ServidorPrueba } from './apoyo/servidor';

const ORGANIZADORA_ESPOL = 'valeria.ortiz@espol.demo.test';
const ORGANIZADOR_UG = 'andres.villacis@ug.demo.test';
const ESTUDIANTE_UG = 'lucia.mendoza@ug.demo.test';
const ESTUDIANTE_UCSG = 'sofia.rivadeneira@ucsg.demo.test';

const SEDE = { campus: 'Campus de Prueba', lugar: 'Aula 12' };
const INSTRUCCIONES = 'Visitantes: entrar por la garita principal con la reserva de Pásate.';

let entorno: ServidorPrueba | undefined;

beforeAll(async () => {
  entorno = await levantarServidorPrueba('PasateFlujoPrueba');
});

afterAll(async () => {
  await entorno?.cerrar();
});

const reservasDe = (r: RespuestaPrueba) => (r.cuerpo?.reservas ?? []) as Array<Record<string, any>>;

/** Conteos esperados del evento publicado (cupo externo 1, una Reserva_Externa de UG). */
function conteosConReservaUg(asistencias: number): ConteosEvento {
  return {
    ofrecidos: 1,
    reservasExternas: 1,
    asistenciasExternas: asistencias,
    porUniversidad: {
      ESPOL: { reservas: 0, asistencias: 0 },
      UG: { reservas: 1, asistencias },
      UCSG: { reservas: 0, asistencias: 0 },
    },
    internas: { reservas: 0, asistencias: 0 },
  };
}

describe('Flujo obligatorio de extremo a extremo contra el servidor local', () => {
  it(
    'R18.10 R18.5 flujo obligatorio: publicar, rechazo Solo_Propia de UG, reserva con UG invitada, asistencia y conteos del panel',
    async () => {
      if (!entorno) throw new Error('El servidor de prueba no arrancó.');
      const { pedir, iniciarSesion, doc, tabla } = entorno;
      // Dentro de 7 días, en hora de Guayaquil: siempre posterior al momento de la solicitud.
      const fecha = partesLocales(new Date(Date.now() + 7 * 24 * 60 * 60 * 1000)).fecha;

      // Paso 1: la organizadora ESPOL publica un evento Invitadas con UG y 1 cupo externo.
      const tokenOrg = await iniciarSesion(ORGANIZADORA_ESPOL);
      const publicado = await pedir('/eventos', {
        token: tokenOrg,
        cuerpo: {
          titulo: 'Taller del flujo obligatorio',
          descripcion: 'Evento de prueba del flujo obligatorio de la demo de Pásate.',
          facilitador: { nombre: 'Facilitador Ficticio', resena: 'Persona ficticia de pruebas.' },
          fecha,
          horaInicio: '15:00',
          horaFin: '17:00',
          modalidad: 'PRESENCIAL',
          sede: SEDE,
          instrucciones: INSTRUCCIONES,
          aforo: 4,
          politica: 'INVITADAS',
          invitadas: ['UG'],
          cupoExterno: 1,
        },
      });
      expect(publicado.estado, 'paso 1: publicar').toBe(201);
      expect(publicado.cuerpo.evento).toMatchObject({
        politica: 'INVITADAS',
        invitadas: ['UG'],
        universidadAnfitriona: 'ESPOL',
        club: { id: ID_CLUB.ESPOL },
        aforo: 4,
        cupoExterno: 1,
        cupoInterno: 3,
        disponibles: { internos: 3, externos: 1 },
      });
      const eventoId = publicado.cuerpo.evento.id as string;

      // Paso 2: la estudiante UG ve y recibe el rechazo del evento Solo_Propia de ESPOL.
      const tokenUg = await iniciarSesion(ESTUDIANTE_UG);
      const textoSoloPropia = 'Solo para estudiantes de ESPOL.';
      const fichaSoloPropia = await pedir(`/eventos/${ID_EVENTO.espolSoloPropia}`, { token: tokenUg });
      expect(fichaSoloPropia.estado, 'paso 2: ficha Solo_Propia').toBe(200);
      expect(fichaSoloPropia.cuerpo.evento.elegibilidad).toMatchObject({
        estado: 'NO_PUEDE_RESERVAR',
        motivo: 'SOLO_UNIVERSIDAD_ANFITRIONA',
        texto: textoSoloPropia,
      });
      const rechazoSoloPropia = await pedir(`/eventos/${ID_EVENTO.espolSoloPropia}/reservas`, { token: tokenUg, cuerpo: {} });
      expect(rechazoSoloPropia.estado, 'paso 2: reservar Solo_Propia').toBe(403);
      expect(rechazoSoloPropia.cuerpo).toMatchObject({ codigo: 'SOLO_UNIVERSIDAD_ANFITRIONA', mensaje: textoSoloPropia });
      expect(typeof rechazoSoloPropia.cuerpo.idSolicitud).toBe('string');
      const reservaSoloPropia = await doc.send(
        new GetCommand({ TableName: tabla, Key: clave.reserva(ID_EVENTO.espolSoloPropia, ID_CUENTA.estUg1), ConsistentRead: true }),
      );
      expect(reservaSoloPropia.Item, 'paso 2: no se crea la reserva').toBeUndefined();
      const fichaSoloPropiaDespues = await pedir(`/eventos/${ID_EVENTO.espolSoloPropia}`, { token: tokenUg });
      expect(fichaSoloPropiaDespues.cuerpo.evento.disponibles).toEqual(fichaSoloPropia.cuerpo.evento.disponibles);

      // Paso 3: la estudiante UCSG no está invitada; el cupo externo sigue en 1.
      const tokenUcsg = await iniciarSesion(ESTUDIANTE_UCSG);
      const fichaUcsg = await pedir(`/eventos/${eventoId}`, { token: tokenUcsg });
      expect(fichaUcsg.cuerpo.evento.elegibilidad).toMatchObject({ estado: 'NO_PUEDE_RESERVAR', motivo: 'UNIVERSIDAD_NO_INVITADA' });
      const rechazoUcsg = await pedir(`/eventos/${eventoId}/reservas`, { token: tokenUcsg, cuerpo: {} });
      expect(rechazoUcsg.estado, 'paso 3: reservar sin invitación').toBe(403);
      expect(rechazoUcsg.cuerpo).toMatchObject({
        codigo: 'UNIVERSIDAD_NO_INVITADA',
        mensaje: fichaUcsg.cuerpo.evento.elegibilidad.texto,
      });
      const fichaUgAntes = await pedir(`/eventos/${eventoId}`, { token: tokenUg });
      expect(fichaUgAntes.cuerpo.evento.disponibles, 'paso 3: el cupo externo sigue libre').toEqual({ internos: 3, externos: 1 });
      expect(fichaUgAntes.cuerpo.evento.elegibilidad).toEqual({ estado: 'PUEDE_RESERVAR', tipo: 'EXTERNA', disponibles: 1 });

      // Paso 4: la estudiante UG reserva el evento con UG invitada y lo ve en Mis reservas.
      const reserva = await pedir(`/eventos/${eventoId}/reservas`, { token: tokenUg, cuerpo: {} });
      expect(reserva.estado, 'paso 4: reservar con UG invitada').toBe(201);
      expect(reserva.cuerpo).toMatchObject({ reserva: { eventoId, tipo: 'EXTERNA' }, sede: SEDE, instrucciones: INSTRUCCIONES });
      // Mis reservas lee GSI2 (eventual): se repite solo el GET hasta que aparezca la reserva.
      const misReservas = await esperarHasta(
        () => pedir('/yo/reservas', { token: tokenUg }),
        (r) => reservasDe(r).some((x) => x.eventoId === eventoId),
        { ...ESPERA_GSI2, descripcion: 'paso 4: la reserva en Mis reservas' },
      );
      expect(misReservas.estado).toBe(200);
      const mias = misReservas.cuerpo.reservas as Array<Record<string, any>>;
      expect(mias.find((r) => r.eventoId === eventoId)).toMatchObject({
        tipo: 'EXTERNA',
        universidadAnfitriona: 'ESPOL',
        sede: SEDE,
        instrucciones: INSTRUCCIONES,
        asistencia: null,
      });
      expect(mias.some((r) => r.eventoId === ID_EVENTO.espolSoloPropia)).toBe(false);

      // Paso 5: el panel muestra la reserva externa de UG; la primera marca de asistencia la cuenta.
      const rutaReservas = `/club/eventos/${eventoId}/reservas`;
      const panelAntes = await pedir(rutaReservas, { token: tokenOrg });
      expect(panelAntes.estado, 'paso 5: panel antes de la marca').toBe(200);
      expect(panelAntes.cuerpo.conteos).toEqual(conteosConReservaUg(0));
      expect(panelAntes.cuerpo.evento.disponibles).toEqual({ internos: 3, externos: 0 });
      expect(panelAntes.cuerpo.reservas).toHaveLength(1);
      expect(panelAntes.cuerpo.reservas[0]).toMatchObject({
        estudiante: { nombre: 'Lucía', apellido: 'Mendoza', universidad: 'UG', carrera: 'Ingeniería en Sistemas' },
        tipo: 'EXTERNA',
        asistencia: null,
      });
      expect(JSON.stringify(panelAntes.cuerpo), 'el panel no muestra correos').not.toContain('@');
      const reservaId = panelAntes.cuerpo.reservas[0].reservaId as string;
      const rutaAsistencia = `${rutaReservas}/${reservaId}/asistencia`;

      const marca1 = await pedir(rutaAsistencia, { metodo: 'PUT', token: tokenOrg });
      expect(marca1.estado, 'paso 5: primera marca').toBe(200);
      expect(marca1.cuerpo.cambiado).toBe(true);
      expect(typeof marca1.cuerpo.asistencia).toBe('string');
      const panelTrasMarca = await pedir(rutaReservas, { token: tokenOrg });
      expect(panelTrasMarca.cuerpo.conteos).toEqual(conteosConReservaUg(1));
      expect(panelTrasMarca.cuerpo.reservas[0].asistencia).toBe(marca1.cuerpo.asistencia);

      // Paso 6 (R18.5): la segunda marca no cambia la marca ni los conteos.
      const marca2 = await pedir(rutaAsistencia, { metodo: 'PUT', token: tokenOrg });
      expect(marca2.estado, 'paso 6: segunda marca').toBe(200);
      expect(marca2.cuerpo).toEqual({ cambiado: false, asistencia: marca1.cuerpo.asistencia });
      const panelTrasSegunda = await pedir(rutaReservas, { token: tokenOrg });
      expect(panelTrasSegunda.cuerpo).toEqual(panelTrasMarca.cuerpo);

      // Mis eventos lee GSI2 (eventual): se repite solo el GET hasta que aparezca el evento publicado.
      const misEventos = await esperarHasta(
        () => pedir('/club/eventos', { token: tokenOrg }),
        (r) => ((r.cuerpo?.proximos ?? []) as Array<Record<string, any>>).some((e) => e.id === eventoId),
        { ...ESPERA_GSI2, descripcion: 'paso 6: el evento publicado en Mis eventos' },
      );
      expect(misEventos.estado).toBe(200);
      const todos = [...misEventos.cuerpo.proximos, ...misEventos.cuerpo.pasados] as Array<Record<string, any>>;
      const enMisEventos = (misEventos.cuerpo.proximos as Array<Record<string, any>>).find((e) => e.id === eventoId);
      expect(enMisEventos?.conteos, 'paso 6: Mis eventos').toEqual(panelTrasMarca.cuerpo.conteos);
      expect(misEventos.cuerpo.resumen, 'paso 6: resumen del club').toEqual(sumarConteos(todos.map((e) => e.conteos as ConteosEvento)));
      expect(misEventos.cuerpo.resumen.asistenciasExternas).toBeGreaterThanOrEqual(1);

      // Se espera la marca exacta en GSI2; el PUT no se repite.
      const misReservasTrasMarca = await esperarHasta(
        () => pedir('/yo/reservas', { token: tokenUg }),
        (r) => reservasDe(r).find((x) => x.eventoId === eventoId)?.asistencia === marca1.cuerpo.asistencia,
        { ...ESPERA_GSI2, descripcion: 'paso 6: la asistencia en Mis reservas' },
      );
      const miReserva = reservasDe(misReservasTrasMarca).find((r) => r.eventoId === eventoId);
      expect(miReserva?.asistencia).toBe(marca1.cuerpo.asistencia);

      // Paso 7: el organizador de otro club no ve las reservas ni marca asistencias.
      const tokenOtroClub = await iniciarSesion(ORGANIZADOR_UG);
      const ajenoLista = await pedir(rutaReservas, { token: tokenOtroClub });
      expect(ajenoLista.estado, 'paso 7: listar reservas ajenas').toBe(403);
      expect(ajenoLista.cuerpo.codigo).toBe('PROHIBIDO');
      expect(ajenoLista.cuerpo).not.toHaveProperty('reservas');
      const ajenoMarca = await pedir(rutaAsistencia, { metodo: 'PUT', token: tokenOtroClub });
      expect(ajenoMarca.estado, 'paso 7: marcar asistencia ajena').toBe(403);
      expect(ajenoMarca.cuerpo.codigo).toBe('PROHIBIDO');
      const panelFinal = await pedir(rutaReservas, { token: tokenOrg });
      expect(panelFinal.cuerpo).toEqual(panelTrasMarca.cuerpo);
    },
    60_000,
  );
});
