// Recorrido mínimo de extremo a extremo por HTTP (tarea 1.7): un organizador ESPOL publica un
// evento Publico_General y un estudiante UG lo reserva, contra el servidor local real
// (`@hono/node-server` + `createApp` + RepositorioDynamo + Identidad_Local) y DynamoDB Local.
//
// La prueba vive en `scripts/test/` y no en `packages/api/test/` porque usa el Demo_Seed
// (`scripts/lib/seed-local.ts`): `@pasate/scripts` ya depende de `@pasate/api`, así que
// importar `scripts` desde `api` crearía una dependencia circular entre workspaces.
//
// Requiere `npm run local:db`. El servidor (`apoyo/servidor.ts`) usa una tabla de nombre único
// que se borra al final, y una contraseña generada al vuelo: no lee el `.env`.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { GetCommand } from '@aws-sdk/lib-dynamodb';
import { clave } from '@pasate/api/items';
import { partesLocales } from '@pasate/core';
import { crearDatosDemo, ID_CLUB } from '../datos-demo';
import { levantarServidorPrueba, type OpcionesPedir, type ServidorPrueba } from './apoyo/servidor';

const ORGANIZADORA_ESPOL = 'valeria.ortiz@espol.demo.test';
const ESTUDIANTE_UG = 'lucia.mendoza@ug.demo.test';

let entorno: ServidorPrueba | undefined;

function servidor(): ServidorPrueba {
  if (!entorno) throw new Error('El servidor de prueba no arrancó.');
  return entorno;
}
const pedir = (ruta: string, init?: OpcionesPedir) => servidor().pedir(ruta, init);
const iniciarSesion = (correo: string) => servidor().iniciarSesion(correo);

beforeAll(async () => {
  entorno = await levantarServidorPrueba('PasateRecorridoPrueba');
});

afterAll(async () => {
  await entorno?.cerrar();
});

describe('Recorrido mínimo por HTTP contra el servidor local', () => {
  const clubEspol = crearDatosDemo(new Date()).clubes.find((c) => c.id === ID_CLUB.ESPOL);
  // Dentro de 7 días, en hora de Guayaquil: siempre posterior al momento de la solicitud.
  const fecha = partesLocales(new Date(Date.now() + 7 * 24 * 60 * 60 * 1000)).fecha;
  /**
   * Publica el evento del recorrido una sola vez y comparte el resultado. Cada caso lo invoca,
   * así R8.12 funciona aunque se ejecute solo (`-t R8.12`) y no depende del orden de R6.1.
   */
  let publicacion: ReturnType<typeof pedir> | undefined;
  const publicarEvento = () => (publicacion ??= publicar());

  async function publicar() {
    const token = await iniciarSesion(ORGANIZADORA_ESPOL);
    return pedir('/eventos', {
      token,
      cuerpo: {
        titulo: 'Taller de recorrido HTTP',
        descripcion: 'Evento de prueba del recorrido mínimo publicar y reservar.',
        facilitador: { nombre: 'Facilitadora Ficticia', resena: 'Persona ficticia de pruebas.' },
        fecha,
        horaInicio: '10:00',
        horaFin: '12:00',
        modalidad: 'PRESENCIAL',
        sede: { campus: 'Campus de Prueba', lugar: 'Aula 7' },
        instrucciones: 'Presenta tu reserva en la garita principal.',
        aforo: 10,
        politica: 'PUBLICO_GENERAL',
        cupoExterno: 3,
        // Claves inyectadas que la API debe ignorar (Req. 1.6, 6.1).
        clubId: ID_CLUB.UG,
        universidadAnfitriona: 'UG',
        reservasExternas: 2,
      },
    });
  }

  it('R6.1 una organizadora ESPOL publica un evento Publico_General en su club aunque el cuerpo inyecte otro', async () => {
    const r = await publicarEvento();

    expect(r.estado).toBe(201);
    expect(r.cuerpo.evento).toMatchObject({
      politica: 'PUBLICO_GENERAL',
      universidadAnfitriona: 'ESPOL',
      club: { id: ID_CLUB.ESPOL, nombre: clubEspol?.nombre, tipo: clubEspol?.tipo },
      cupoExterno: 3,
      disponibles: { internos: 7, externos: 3 },
      elegibilidad: { estado: 'NO_PUEDE_RESERVAR', motivo: 'NO_ES_ESTUDIANTE', disponibles: null },
    });
    const eventoId = r.cuerpo.evento.id as string;

    const { doc, tabla } = servidor();
    const item = await doc.send(new GetCommand({ TableName: tabla, Key: clave.evento(eventoId), ConsistentRead: true }));
    expect(item.Item).toMatchObject({ clubId: ID_CLUB.ESPOL, universidadAnfitriona: 'ESPOL', reservasInternas: 0, reservasExternas: 0 });
  });

  it('R8.12 un estudiante UG reserva, recibe 201 con sede e instrucciones y el contador externo sube a 1', async () => {
    const publicado = await publicarEvento();
    expect(publicado.estado, 'publicación del evento').toBe(201);
    const eventoId = publicado.cuerpo.evento.id as string;
    const token = await iniciarSesion(ESTUDIANTE_UG);

    // R7.6: antes de reservar, la ficha dice que puede reservar en la bolsa externa.
    const antes = await pedir(`/eventos/${eventoId}`, { token });
    expect(antes.cuerpo.evento.elegibilidad).toEqual({ estado: 'PUEDE_RESERVAR', tipo: 'EXTERNA', disponibles: 3 });

    const r = await pedir(`/eventos/${eventoId}/reservas`, { token, cuerpo: {} });
    expect(r.estado).toBe(201);
    expect(r.cuerpo).toMatchObject({
      reserva: { eventoId, tipo: 'EXTERNA' },
      sede: { campus: 'Campus de Prueba', lugar: 'Aula 7' },
      instrucciones: 'Presenta tu reserva en la garita principal.',
    });

    const ficha = await pedir(`/eventos/${eventoId}`, { token });
    expect(ficha.estado).toBe(200);
    expect(ficha.cuerpo.evento.disponibles).toEqual({ internos: 7, externos: 2 });
    expect(ficha.cuerpo.evento.elegibilidad).toMatchObject({ estado: 'YA_RESERVADO', tipo: 'EXTERNA', disponibles: 2 });

    const repetida = await pedir(`/eventos/${eventoId}/reservas`, { token, cuerpo: {} });
    expect(repetida.estado).toBe(409);
    expect(repetida.cuerpo.codigo).toBe('YA_RESERVADO');

    const { doc, tabla } = servidor();
    const item = await doc.send(new GetCommand({ TableName: tabla, Key: clave.evento(eventoId), ConsistentRead: true }));
    expect(item.Item).toMatchObject({ reservasExternas: 1, reservasInternas: 0 });
  });
});
