// Integración del repositorio contra DynamoDB Local. Requiere `npm run local:db`.
// Si DynamoDB Local no responde, las pruebas fallan con un mensaje que lo indica
// (no se saltan en silencio, para que `npm test` nunca dé un verde falso).
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ListTablesCommand, type DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { BatchGetCommand, GetCommand, PutCommand, type DynamoDBDocumentClient } from '@aws-sdk/lib-dynamodb';
import type { CuentaAutorizada, Evento } from '@pasate/core';
import { crearClienteDocumento, crearClienteDynamo, type ConfigDynamo } from '../src/repositorio/config';
import { MAX_INTENTOS_BATCH_GET, RepositorioDynamo } from '../src/repositorio/dynamo';
import { clave } from '../src/repositorio/items';
import { borrarTabla, crearTablaSiNoExiste } from '../src/repositorio/tabla';

const config: ConfigDynamo = {
  region: 'us-east-1',
  endpoint: process.env.DYNAMO_ENDPOINT?.trim() || 'http://localhost:8000',
  tabla: `PasatePrueba-${Date.now()}-${randomUUID().slice(0, 8)}`,
};

let cliente: DynamoDBClient;
let doc: DynamoDBDocumentClient;
let repo: RepositorioDynamo;

const AHORA = new Date('2026-12-21T15:00:00.000Z');

function nuevoEvento(cambios: Partial<Evento> = {}): Evento {
  return {
    id: randomUUID(),
    titulo: 'Taller de integración',
    descripcion: 'Evento de prueba de integración.',
    facilitador: { nombre: 'Facilitador Demo', resena: '' },
    inicio: new Date('2026-12-22T15:00:00.000Z'),
    fin: new Date('2026-12-22T17:00:00.000Z'),
    modalidad: 'PRESENCIAL',
    sede: { campus: 'Campus Demo', lugar: 'Aula 1' },
    instrucciones: 'Presentar la reserva en la entrada.',
    aforo: 3,
    politica: 'PUBLICO_GENERAL',
    invitadas: [],
    cupoExterno: 1,
    clubId: 'club-espol',
    universidadAnfitriona: 'ESPOL',
    esDemo: true,
    ...cambios,
  };
}

const estudiante = (universidad: CuentaAutorizada['universidad']): CuentaAutorizada => ({
  sub: `sub-${universidad}-${randomUUID()}`,
  universidad,
  rol: 'ESTUDIANTE',
});

async function leerReserva(eventoId: string, sub: string) {
  const r = await doc.send(new GetCommand({ TableName: config.tabla, Key: clave.reserva(eventoId, sub), ConsistentRead: true }));
  return r.Item;
}

beforeAll(async () => {
  cliente = crearClienteDynamo(config, { maxAttempts: 1 });
  try {
    await cliente.send(new ListTablesCommand({ Limit: 1 }));
  } catch (e) {
    const detalle = e instanceof Error ? e.message || (e as NodeJS.ErrnoException).code || e.name : String(e);
    throw new Error(
      `DynamoDB Local no responde en ${config.endpoint} (${detalle}). Arráncalo con \`npm run local:db\` y vuelve a ejecutar \`npm test\`.`,
    );
  }
  await crearTablaSiNoExiste(cliente, config.tabla);
  doc = crearClienteDocumento(cliente);
  repo = new RepositorioDynamo(doc, config.tabla);
});

afterAll(async () => {
  if (cliente) {
    await borrarTabla(cliente, config.tabla).catch(() => undefined);
    cliente.destroy();
  }
});

describe('RepositorioDynamo contra DynamoDB Local', () => {
  it('R9.1 crearTablaSiNoExiste es idempotente', async () => {
    await expect(crearTablaSiNoExiste(cliente, config.tabla)).resolves.toBe('EXISTENTE');
  });

  it('R9.1 crea y lee un evento con contadores en cero; listarEventos ordena por inicio', async () => {
    const tarde = nuevoEvento({ inicio: new Date('2026-12-23T20:00:00.000Z'), fin: new Date('2026-12-23T22:00:00.000Z') });
    const temprano = nuevoEvento({ inicio: new Date('2026-12-22T13:00:00.000Z'), fin: new Date('2026-12-22T14:00:00.000Z') });
    await repo.crearEvento(tarde);
    await repo.crearEvento(temprano);

    expect(await repo.obtenerEvento(tarde.id)).toEqual({ ...tarde, reservasInternas: 0, reservasExternas: 0 });
    expect(await repo.obtenerEvento('no-existe')).toBeNull();

    const ids = (await repo.listarEventos()).map((e) => e.id);
    expect(ids.indexOf(temprano.id)).toBeGreaterThanOrEqual(0);
    expect(ids.indexOf(temprano.id)).toBeLessThan(ids.indexOf(tarde.id));
  });

  it('R9.1 obtenerCuenta y obtenerClub leen sus ítems o devuelven null', async () => {
    await doc.send(
      new PutCommand({
        TableName: config.tabla,
        Item: {
          ...clave.cuenta('sub-org'),
          entidad: 'CUENTA',
          sub: 'sub-org',
          correo: 'org@espol.demo.test',
          nombre: 'Org',
          apellido: 'Demo',
          universidad: 'ESPOL',
          rol: 'ORGANIZADOR',
          clubId: 'club-espol',
          intereses: [],
          esDemo: true,
          creadoPorRegistro: false,
        },
      }),
    );
    await doc.send(
      new PutCommand({
        TableName: config.tabla,
        Item: {
          ...clave.club('club-espol'),
          GSI1PK: 'CLUBES',
          GSI1SK: 'ESPOL#Club Demo',
          entidad: 'CLUB',
          id: 'club-espol',
          nombre: 'Club Demo',
          tipo: 'CLUB',
          universidad: 'ESPOL',
          descripcion: 'Club de demostración.',
          enlaces: [],
          esDemo: true,
        },
      }),
    );
    expect(await repo.obtenerCuenta('sub-org')).toMatchObject({ sub: 'sub-org', rol: 'ORGANIZADOR', clubId: 'club-espol' });
    expect(await repo.obtenerCuenta('sub-nadie')).toBeNull();
    expect(await repo.obtenerClub('club-espol')).toMatchObject({ id: 'club-espol', universidad: 'ESPOL', tipo: 'CLUB' });
    expect(await repo.obtenerClub('club-nadie')).toBeNull();
  });

  it('R8.13 cada reserva incrementa solo el contador de su bolsa', async () => {
    const e = nuevoEvento();
    await repo.crearEvento(e);

    const externa = await repo.reservar(e, estudiante('UG'), 'EXTERNA', AHORA);
    expect(externa).toMatchObject({ ok: true, reserva: { tipo: 'EXTERNA', universidadEstudiante: 'UG' } });
    expect(await repo.obtenerEvento(e.id)).toMatchObject({ reservasInternas: 0, reservasExternas: 1 });

    const interna = await repo.reservar(e, estudiante('ESPOL'), 'INTERNA', AHORA);
    expect(interna.ok).toBe(true);
    expect(await repo.obtenerEvento(e.id)).toMatchObject({ reservasInternas: 1, reservasExternas: 1 });
  });

  it('R9.3 la segunda reserva del mismo estudiante es DUPLICADA y no cambia los contadores', async () => {
    const e = nuevoEvento({ cupoExterno: 2 });
    await repo.crearEvento(e);
    const est = estudiante('UG');

    expect((await repo.reservar(e, est, 'EXTERNA', AHORA)).ok).toBe(true);
    expect(await repo.reservar(e, est, 'EXTERNA', AHORA)).toEqual({ ok: false, causa: 'DUPLICADA' });
    expect(await repo.obtenerEvento(e.id)).toMatchObject({ reservasInternas: 0, reservasExternas: 1 });
  });

  it('R9.1 con la bolsa externa llena da CONDICION_EVENTO sin crear la reserva ni cambiar cupos', async () => {
    const e = nuevoEvento({ cupoExterno: 1 });
    await repo.crearEvento(e);
    expect((await repo.reservar(e, estudiante('UG'), 'EXTERNA', AHORA)).ok).toBe(true);

    const tarde = estudiante('UCSG');
    expect(await repo.reservar(e, tarde, 'EXTERNA', AHORA)).toEqual({ ok: false, causa: 'CONDICION_EVENTO' });
    expect(await leerReserva(e.id, tarde.sub)).toBeUndefined();
    expect(await repo.obtenerEvento(e.id)).toMatchObject({ reservasInternas: 0, reservasExternas: 1 });

    // R8.13: la bolsa interna sigue disponible aunque la externa esté agotada.
    expect((await repo.reservar(e, estudiante('ESPOL'), 'INTERNA', AHORA)).ok).toBe(true);
  });

  it('R8.13 un evento sin cupo externo rechaza la reserva externa aunque haya cupo interno', async () => {
    const e = nuevoEvento({ politica: 'SOLO_PROPIA', cupoExterno: 0 });
    await repo.crearEvento(e);
    expect(await repo.reservar(e, estudiante('UG'), 'EXTERNA', AHORA)).toEqual({ ok: false, causa: 'CONDICION_EVENTO' });
    expect(await repo.obtenerEvento(e.id)).toMatchObject({ reservasInternas: 0, reservasExternas: 0 });
  });

  it('R9.1 con el evento iniciado da CONDICION_EVENTO sin cambios', async () => {
    const e = nuevoEvento();
    await repo.crearEvento(e);
    const est = estudiante('ESPOL');

    expect(await repo.reservar(e, est, 'INTERNA', e.inicio)).toEqual({ ok: false, causa: 'CONDICION_EVENTO' });
    expect(await repo.reservar(e, est, 'INTERNA', new Date(e.inicio.getTime() + 60_000))).toEqual({
      ok: false,
      causa: 'CONDICION_EVENTO',
    });
    expect(await leerReserva(e.id, est.sub)).toBeUndefined();
    expect(await repo.obtenerEvento(e.id)).toMatchObject({ reservasInternas: 0, reservasExternas: 0 });
  });

  it('R8.6 obtenerReserva devuelve la reserva propia o null', async () => {
    const e = nuevoEvento();
    await repo.crearEvento(e);
    const est = estudiante('UG');
    expect(await repo.obtenerReserva(e.id, est.sub)).toBeNull();

    const r = await repo.reservar(e, est, 'EXTERNA', AHORA);
    expect(r.ok).toBe(true);
    expect(await repo.obtenerReserva(e.id, est.sub)).toEqual({
      eventoId: e.id,
      sub: est.sub,
      universidadEstudiante: 'UG',
      universidadAnfitriona: 'ESPOL',
      tipo: 'EXTERNA',
      creadaEn: AHORA,
      esDemo: false,
    });
    expect(await repo.obtenerReserva(e.id, estudiante('UG').sub)).toBeNull();
  });

  it('R7.6 listarIdsEventosReservados devuelve solo los eventos reservados por el estudiante', async () => {
    const a = nuevoEvento({ cupoExterno: 2 });
    const b = nuevoEvento({ cupoExterno: 2 });
    const sinReserva = nuevoEvento();
    await Promise.all([a, b, sinReserva].map((e) => repo.crearEvento(e)));
    const est = estudiante('UCSG');
    const otro = estudiante('UG');
    expect(await repo.listarIdsEventosReservados(est.sub)).toEqual([]);

    expect((await repo.reservar(a, est, 'EXTERNA', AHORA)).ok).toBe(true);
    expect((await repo.reservar(b, est, 'EXTERNA', AHORA)).ok).toBe(true);
    expect((await repo.reservar(a, otro, 'EXTERNA', AHORA)).ok).toBe(true);

    expect((await repo.listarIdsEventosReservados(est.sub)).sort()).toEqual([a.id, b.id].sort());
    expect(await repo.listarIdsEventosReservados(otro.sub)).toEqual([a.id]);
  });

  it('R10.2 listarReservasDeEstudiante devuelve solo las reservas completas del estudiante, por inicio', async () => {
    const tarde = nuevoEvento({ inicio: new Date('2026-12-28T15:00:00.000Z'), fin: new Date('2026-12-28T17:00:00.000Z') });
    const temprano = nuevoEvento({ inicio: new Date('2026-12-22T13:00:00.000Z'), fin: new Date('2026-12-22T14:00:00.000Z') });
    await Promise.all([tarde, temprano].map((e) => repo.crearEvento(e)));
    const est = estudiante('UG');
    const otro = estudiante('ESPOL');
    expect(await repo.listarReservasDeEstudiante(est.sub)).toEqual([]);

    expect((await repo.reservar(tarde, est, 'EXTERNA', AHORA)).ok).toBe(true);
    expect((await repo.reservar(temprano, est, 'EXTERNA', AHORA)).ok).toBe(true);
    expect((await repo.reservar(temprano, otro, 'INTERNA', AHORA)).ok).toBe(true);

    const propias = await repo.listarReservasDeEstudiante(est.sub);
    expect(propias.map((r) => r.eventoId)).toEqual([temprano.id, tarde.id]);
    expect(propias[0]).toEqual({
      eventoId: temprano.id,
      sub: est.sub,
      universidadEstudiante: 'UG',
      universidadAnfitriona: 'ESPOL',
      tipo: 'EXTERNA',
      creadaEn: AHORA,
      esDemo: false,
    });
    expect(await repo.listarReservasDeEstudiante(otro.sub)).toMatchObject([{ eventoId: temprano.id, sub: otro.sub, tipo: 'INTERNA' }]);
  });

  it('R10.1 obtenerEventos lee en lotes de 100, sin repetidos y omitiendo los inexistentes', async () => {
    const eventos = Array.from({ length: 101 }, () => nuevoEvento());
    await Promise.all(eventos.map((e) => repo.crearEvento(e)));
    const lotes: number[] = [];
    const consistentes: (boolean | undefined)[] = [];
    const docContado = {
      send: (comando: unknown) => {
        if (comando instanceof BatchGetCommand) {
          lotes.push(comando.input.RequestItems?.[config.tabla]?.Keys?.length ?? 0);
          consistentes.push(comando.input.RequestItems?.[config.tabla]?.ConsistentRead);
        }
        return doc.send(comando as BatchGetCommand);
      },
    } as unknown as DynamoDBDocumentClient;
    const repoContado = new RepositorioDynamo(docContado, config.tabla);

    const ids = [...eventos.map((e) => e.id), eventos[0]!.id, 'no-existe'];
    const leidos = await repoContado.obtenerEventos(ids);
    expect(lotes).toEqual([100, 2]);
    // Lectura consistente: un evento recién reservado no se descarta de Mis reservas (revisión 3.11).
    expect(consistentes).toEqual([true, true]);
    expect(leidos.map((e) => e.id).sort()).toEqual(eventos.map((e) => e.id).sort());
    expect(leidos.find((e) => e.id === eventos[5]!.id)).toEqual({ ...eventos[5], reservasInternas: 0, reservasExternas: 0 });
    expect(await repo.obtenerEventos([])).toEqual([]);
  });

  it('R10.1 obtenerEventos reenvía las UnprocessedKeys hasta leer todos los eventos', async () => {
    const eventos = Array.from({ length: 3 }, () => nuevoEvento());
    await Promise.all(eventos.map((e) => repo.crearEvento(e)));
    // Simula una respuesta parcial de DynamoDB: en la primera llamada solo procesa la primera clave
    // (contra DynamoDB Local) y devuelve el resto como UnprocessedKeys.
    const enviadas: number[] = [];
    const esperas: number[] = [];
    const docParcial = {
      send: async (comando: unknown) => {
        if (!(comando instanceof BatchGetCommand)) return doc.send(comando as BatchGetCommand);
        const claves = comando.input.RequestItems?.[config.tabla]?.Keys ?? [];
        enviadas.push(claves.length);
        if (enviadas.length > 1) return doc.send(comando);
        const [primera, ...resto] = claves;
        const r = await doc.send(new BatchGetCommand({ RequestItems: { [config.tabla]: { Keys: [primera!] } } }));
        return { ...r, UnprocessedKeys: { [config.tabla]: { Keys: resto } } };
      },
    } as unknown as DynamoDBDocumentClient;
    const repoParcial = new RepositorioDynamo(docParcial, config.tabla, async (intento) => {
      esperas.push(intento);
    });

    const leidos = await repoParcial.obtenerEventos(eventos.map((e) => e.id));
    expect(enviadas).toEqual([3, 2]);
    expect(esperas).toEqual([1]);
    expect(leidos.map((e) => e.id).sort()).toEqual(eventos.map((e) => e.id).sort());
  });

  it('R10.1 obtenerEventos falla si DynamoDB sigue sin procesar claves tras el máximo de intentos', async () => {
    const e = nuevoEvento();
    await repo.crearEvento(e);
    let llamadas = 0;
    const docSaturado = {
      send: async (comando: unknown) => {
        if (!(comando instanceof BatchGetCommand)) return doc.send(comando as BatchGetCommand);
        llamadas += 1;
        return { Responses: { [config.tabla]: [] }, UnprocessedKeys: comando.input.RequestItems };
      },
    } as unknown as DynamoDBDocumentClient;
    const repoSaturado = new RepositorioDynamo(docSaturado, config.tabla, async () => undefined);

    await expect(repoSaturado.obtenerEventos([e.id])).rejects.toThrow(/sin procesar/);
    expect(llamadas).toBe(MAX_INTENTOS_BATCH_GET);
  });

  it('R11.1 listarEventosDeClub devuelve solo los eventos del club, por inicio, incluidos los terminados', async () => {
    const clubId = `club-${randomUUID()}`;
    const tarde = nuevoEvento({ clubId, inicio: new Date('2026-12-28T15:00:00.000Z'), fin: new Date('2026-12-28T17:00:00.000Z') });
    const pasado = nuevoEvento({ clubId, inicio: new Date('2026-12-01T15:00:00.000Z'), fin: new Date('2026-12-01T17:00:00.000Z') });
    const ajeno = nuevoEvento({ clubId: `club-${randomUUID()}` });
    await Promise.all([tarde, pasado, ajeno].map((e) => repo.crearEvento(e)));
    // Una reserva del club no debe confundirse con un evento en GSI2.
    expect((await repo.reservar(tarde, estudiante('UG'), 'EXTERNA', AHORA)).ok).toBe(true);

    const eventos = await repo.listarEventosDeClub(clubId);
    expect(eventos.map((e) => e.id)).toEqual([pasado.id, tarde.id]);
    expect(eventos[1]).toEqual({ ...tarde, reservasInternas: 0, reservasExternas: 1 });
    expect(await repo.listarEventosDeClub(`club-${randomUUID()}`)).toEqual([]);
  });

  it('R11.2 listarReservasDeEvento devuelve solo las reservas del evento, sin el ítem META', async () => {
    const e = nuevoEvento({ aforo: 5, cupoExterno: 3 });
    const otro = nuevoEvento({ cupoExterno: 2 });
    await Promise.all([e, otro].map((x) => repo.crearEvento(x)));
    const [ug, ucsg, espol] = [estudiante('UG'), estudiante('UCSG'), estudiante('ESPOL')];
    expect(await repo.listarReservasDeEvento(e.id)).toEqual([]);
    expect((await repo.reservar(e, ug, 'EXTERNA', AHORA)).ok).toBe(true);
    expect((await repo.reservar(e, ucsg, 'EXTERNA', AHORA)).ok).toBe(true);
    expect((await repo.reservar(e, espol, 'INTERNA', AHORA)).ok).toBe(true);
    expect((await repo.reservar(otro, ug, 'EXTERNA', AHORA)).ok).toBe(true);

    const reservas = await repo.listarReservasDeEvento(e.id);
    expect(reservas.map((r) => r.sub)).toEqual([ug.sub, ucsg.sub, espol.sub].sort());
    expect(reservas.find((r) => r.sub === espol.sub)).toEqual({
      eventoId: e.id,
      sub: espol.sub,
      universidadEstudiante: 'ESPOL',
      universidadAnfitriona: 'ESPOL',
      tipo: 'INTERNA',
      creadaEn: AHORA,
      esDemo: false,
    });
  });

  it('R11.2 obtenerCuentas lee en lotes de 100 con lectura consistente, sin repetidos y omitiendo las inexistentes', async () => {
    const subs = Array.from({ length: 101 }, () => `sub-${randomUUID()}`);
    await Promise.all(
      subs.map((sub, i) =>
        doc.send(
          new PutCommand({
            TableName: config.tabla,
            Item: {
              ...clave.cuenta(sub),
              entidad: 'CUENTA',
              sub,
              correo: `est${i}@ug.demo.test`,
              nombre: `Nombre${i}`,
              apellido: 'Demo',
              universidad: 'UG',
              rol: 'ESTUDIANTE',
              carrera: 'Carrera Demo',
              intereses: [],
              esDemo: true,
              creadoPorRegistro: false,
            },
          }),
        ),
      ),
    );
    const lotes: { claves: number; consistente: boolean | undefined }[] = [];
    const docContado = {
      send: (comando: unknown) => {
        if (comando instanceof BatchGetCommand) {
          const pedido = comando.input.RequestItems?.[config.tabla];
          lotes.push({ claves: pedido?.Keys?.length ?? 0, consistente: pedido?.ConsistentRead });
        }
        return doc.send(comando as BatchGetCommand);
      },
    } as unknown as DynamoDBDocumentClient;

    const cuentas = await new RepositorioDynamo(docContado, config.tabla).obtenerCuentas([...subs, subs[0]!, 'sub-nadie']);
    expect(lotes).toEqual([
      { claves: 100, consistente: true },
      { claves: 2, consistente: true },
    ]);
    expect(cuentas.map((c) => c.sub).sort()).toEqual([...subs].sort());
    expect(cuentas.find((c) => c.sub === subs[3])).toMatchObject({ nombre: 'Nombre3', universidad: 'UG', carrera: 'Carrera Demo' });
    expect(await repo.obtenerCuentas([])).toEqual([]);
  });

  it('R11.5 R11.6 R11.8 marcarAsistencia marca una vez, conserva la marca y no crea reservas inexistentes', async () => {
    const e = nuevoEvento();
    const otro = nuevoEvento();
    await Promise.all([e, otro].map((x) => repo.crearEvento(x)));
    const est = estudiante('UG');
    expect((await repo.reservar(e, est, 'EXTERNA', AHORA)).ok).toBe(true);

    const marca = new Date('2026-12-22T15:10:00.000Z');
    expect(await repo.marcarAsistencia(e.id, est.sub, marca)).toEqual({ estado: 'MARCADA', asistenciaEn: marca });
    expect(await repo.marcarAsistencia(e.id, est.sub, new Date('2026-12-22T16:00:00.000Z'))).toEqual({
      estado: 'YA_MARCADA',
      asistenciaEn: marca,
    });
    expect((await leerReserva(e.id, est.sub))?.asistenciaEn).toBe(marca.toISOString());

    // R11.8: la reserva existe en `e`, no en `otro`; y un id inexistente tampoco crea ítems.
    expect(await repo.marcarAsistencia(otro.id, est.sub, marca)).toEqual({ estado: 'NO_EXISTE' });
    expect(await repo.marcarAsistencia(e.id, 'sub-nadie', marca)).toEqual({ estado: 'NO_EXISTE' });
    expect(await leerReserva(otro.id, est.sub)).toBeUndefined();
    expect(await leerReserva(e.id, 'sub-nadie')).toBeUndefined();
  });

  it('R11.7 diez marcas simultáneas sobre la misma reserva registran una sola Asistencia', async () => {
    const e = nuevoEvento();
    await repo.crearEvento(e);
    const est = estudiante('UCSG');
    expect((await repo.reservar(e, est, 'EXTERNA', AHORA)).ok).toBe(true);

    const momentos = Array.from({ length: 10 }, (_, i) => new Date(Date.UTC(2026, 11, 22, 15, i)));
    const resultados = await Promise.all(momentos.map((m) => repo.marcarAsistencia(e.id, est.sub, m)));
    const marcadas = resultados.filter((r) => r.estado === 'MARCADA');
    expect(marcadas).toHaveLength(1);
    expect(resultados.filter((r) => r.estado === 'YA_MARCADA')).toHaveLength(9);
    const ganadora = (marcadas[0] as { asistenciaEn: Date }).asistenciaEn;
    // Todas informan la misma marca, que es la guardada.
    for (const r of resultados) expect(r).toMatchObject({ asistenciaEn: ganadora });
    expect((await leerReserva(e.id, est.sub))?.asistenciaEn).toBe(ganadora.toISOString());
    expect(await repo.listarReservasDeEvento(e.id)).toEqual([expect.objectContaining({ sub: est.sub, asistenciaEn: ganadora })]);
  });

  it('R9.1 reservar en un evento inexistente da CONDICION_EVENTO sin crear la reserva', async () => {
    const e = nuevoEvento();
    const est = estudiante('UG');
    expect(await repo.reservar(e, est, 'EXTERNA', AHORA)).toEqual({ ok: false, causa: 'CONDICION_EVENTO' });
    expect(await leerReserva(e.id, est.sub)).toBeUndefined();
    expect(await repo.obtenerEvento(e.id)).toBeNull();
  });
});
