// Recorrido mínimo de extremo a extremo por HTTP (tarea 1.7): un organizador ESPOL publica un
// evento Publico_General y un estudiante UG lo reserva, contra el servidor local real
// (`@hono/node-server` + `createApp` + RepositorioDynamo + Identidad_Local) y DynamoDB Local.
//
// La prueba vive en `scripts/test/` y no en `packages/api/test/` porque usa el Demo_Seed
// (`scripts/lib/seed-local.ts`): `@pasate/scripts` ya depende de `@pasate/api`, así que
// importar `scripts` desde `api` crearía una dependencia circular entre workspaces.
//
// Requiere `npm run local:db`. Usa una tabla de nombre único que se borra al final, y una
// contraseña generada al vuelo: no lee el `.env`.
import { randomUUID } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { serve, type ServerType } from '@hono/node-server';
import { ListTablesCommand, type DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { GetCommand, type DynamoDBDocumentClient } from '@aws-sdk/lib-dynamodb';
import { createApp } from '@pasate/api/app';
import { crearClienteDocumento } from '@pasate/api/config';
import { RepositorioDynamo } from '@pasate/api/dynamo';
import { crearIdentidadLocal } from '@pasate/api/identidadLocal';
import { clave } from '@pasate/api/items';
import { crearLoggerJson } from '@pasate/api/log';
import { borrarTabla, crearTablaSiNoExiste } from '@pasate/api/tabla';
import { partesLocales } from '@pasate/core';
import { crearDatosDemo, ID_CLUB } from '../datos-demo';
import { crearClienteLocal, endpointLocal } from '../lib/local';
import { sembrar } from '../lib/seed-local';

const endpoint = endpointLocal();
const tabla = `PasateRecorridoPrueba-${Date.now()}-${randomUUID().slice(0, 8)}`;
// Contraseña generada al vuelo: no es un secreto y no se guarda en ningún archivo.
const CONTRASENA = `prueba-${randomUUID()}-1a`;
const ENV_LOCAL = { PASATE_ENTORNO: 'local', PASATE_IDENTIDAD: 'local' };
const ORIGEN = 'http://localhost:5173';
const ORGANIZADORA_ESPOL = 'valeria.ortiz@espol.demo.test';
const ESTUDIANTE_UG = 'lucia.mendoza@ug.demo.test';

let cliente: DynamoDBClient;
let doc: DynamoDBDocumentClient;
let servidor: ServerType | undefined;
let base: string;

async function pedir(ruta: string, init: { metodo?: string; token?: string; cuerpo?: unknown } = {}) {
  const res = await fetch(`${base}${ruta}`, {
    method: init.metodo ?? (init.cuerpo === undefined ? 'GET' : 'POST'),
    headers: {
      ...(init.cuerpo === undefined ? {} : { 'content-type': 'application/json' }),
      ...(init.token ? { authorization: `Bearer ${init.token}` } : {}),
    },
    ...(init.cuerpo === undefined ? {} : { body: JSON.stringify(init.cuerpo) }),
  });
  const texto = await res.text();
  return { estado: res.status, cuerpo: (texto === '' ? null : JSON.parse(texto)) as Record<string, any> };
}

async function iniciarSesion(correo: string): Promise<string> {
  const r = await pedir('/local/auth/login', { cuerpo: { correo, contrasena: CONTRASENA } });
  expect(r.estado, `login de ${correo}`).toBe(200);
  return r.cuerpo.token as string;
}

function escuchar(app: ReturnType<typeof createApp>): Promise<{ servidor: ServerType; puerto: number }> {
  return new Promise((resolve, reject) => {
    const s = serve({ fetch: app.fetch, port: 0, hostname: '127.0.0.1' }, (info: AddressInfo) =>
      resolve({ servidor: s, puerto: info.port }),
    );
    s.once('error', reject);
  });
}

function cerrar(s: ServerType): Promise<void> {
  return new Promise((resolve) => {
    if ('closeAllConnections' in s) s.closeAllConnections();
    s.close(() => resolve());
  });
}

beforeAll(async () => {
  cliente = crearClienteLocal(endpoint);
  try {
    await cliente.send(new ListTablesCommand({ Limit: 1 }));
  } catch (e) {
    const detalle = e instanceof Error ? e.message || e.name : String(e);
    throw new Error(`DynamoDB Local no responde en ${endpoint} (${detalle}). Arráncalo con \`npm run local:db\`.`);
  }
  await crearTablaSiNoExiste(cliente, tabla);
  doc = crearClienteDocumento(cliente);
  await sembrar(doc, tabla, { ahora: new Date(), contrasena: CONTRASENA });

  const repo = new RepositorioDynamo(doc, tabla);
  const reloj = () => new Date();
  const identidad = crearIdentidadLocal({ credenciales: repo, reloj, env: ENV_LOCAL });
  const app = createApp({
    repo,
    identidad: identidad.resolver,
    rutasIdentidadLocal: identidad.rutas,
    reloj,
    log: crearLoggerJson(() => undefined),
    origenWeb: ORIGEN,
  });
  const r = await escuchar(app);
  servidor = r.servidor;
  base = `http://127.0.0.1:${r.puerto}`;
});

afterAll(async () => {
  if (servidor) await cerrar(servidor);
  if (cliente) {
    await borrarTabla(cliente, tabla).catch(() => undefined);
    cliente.destroy();
  }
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

    const item = await doc.send(new GetCommand({ TableName: tabla, Key: clave.evento(eventoId), ConsistentRead: true }));
    expect(item.Item).toMatchObject({ reservasExternas: 1, reservasInternas: 0 });
  });
});
