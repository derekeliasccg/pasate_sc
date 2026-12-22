// Concurrencia de reservas y de marcas de asistencia por HTTP contra DynamoDB Local (tarea 7.2).
// Requiere `npm run local:db`.
//
// Las solicitudes pasan por el servidor HTTP real (`@hono/node-server` sobre `createApp`), con
// `RepositorioDynamo` y la Identidad_Local, y se lanzan en paralelo con `Promise.all`. Así se
// cubre el flujo completo de la reserva: evaluación, transacción condicional y reevaluación tras
// una cancelación, con la espera aleatoria real de 20–200 ms si hubiera reintentos
// (`esperarReintento` no se inyecta).
//
// Observado en DynamoDB Local: las transacciones sobre el mismo ítem se serializan, así que las
// perdedoras se cancelan con `ConditionalCheckFailed` (CONDICION_EVENTO o DUPLICADA) y no con
// `TransactionConflict`. El informe de `afterAll` (con `--reporter=verbose`) muestra el resultado
// de cada transacción por caso. Las pruebas no exigen un número de conflictos, solo el resultado.
//
// Vive en `packages/api/test/` porque no necesita el Demo_Seed: crea sus propias cuentas,
// credenciales locales y eventos con los conversores de `src/repositorio/items.ts`, en una tabla
// de nombre único que se borra al final. La contraseña se genera al vuelo y no lee el `.env`.
import { randomUUID } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { serve, type ServerType } from '@hono/node-server';
import type { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { PutCommand, QueryCommand, type DynamoDBDocumentClient } from '@aws-sdk/lib-dynamodb';
import type { CuentaAutorizada, Evento, RegistroCuenta, TipoReserva, Universidad } from '@pasate/core';
import { createApp } from '../src/app';
import { hashearContrasena, type HashLocal } from '../src/identidad/hashLocal';
import { crearIdentidadLocal } from '../src/identidad/local';
import { crearClienteDocumento, crearClienteDynamo, type ConfigDynamo } from '../src/repositorio/config';
import { RepositorioDynamo } from '../src/repositorio/dynamo';
import { clave, credLocalAItem, cuentaAItem } from '../src/repositorio/items';
import { borrarTabla, crearTablaSiNoExiste } from '../src/repositorio/tabla';
import type { EventoConCupos, ResultadoReserva } from '../src/repositorio/tipos';
import { endpointDynamoPruebas } from './apoyo/dynamoLocal';

const config: ConfigDynamo = {
  region: 'us-east-1',
  endpoint: endpointDynamoPruebas(),
  tabla: `PasateConcurrencia-${Date.now()}-${randomUUID().slice(0, 8)}`,
};
// Contraseña generada al vuelo: no es un secreto y no se guarda en ningún archivo.
const CONTRASENA = `prueba-${randomUUID()}-1a`;
const ENV_LOCAL = { PASATE_ENTORNO: 'local', PASATE_IDENTIDAD: 'local' };
const ORIGEN = 'http://localhost:5173';
const CLUB_ESPOL = `club-espol-${randomUUID().slice(0, 8)}`;
const N = 10;

/**
 * RepositorioDynamo con dos ayudas de prueba que no reemplazan ninguna escritura:
 * - registra la causa de cada transacción de reserva (para saber si hubo conflictos reales);
 * - puede devolver una vez una lectura desfasada del evento o de la reserva propia, para que la
 *   API intente una transacción que DynamoDB Local rechaza (Req. 9.5).
 */
class RepositorioObservado extends RepositorioDynamo {
  readonly causas: ('OK' | Extract<ResultadoReserva, { ok: false }>['causa'])[] = [];
  private readonly eventosDesfasados = new Map<string, EventoConCupos>();
  private readonly reservasOcultas = new Set<string>();

  desfasarEventoUnaVez(e: EventoConCupos): void {
    this.eventosDesfasados.set(e.id, e);
  }

  ocultarReservaUnaVez(eventoId: string, sub: string): void {
    this.reservasOcultas.add(`${eventoId}#${sub}`);
  }

  override async obtenerEvento(id: string): Promise<EventoConCupos | null> {
    const desfasado = this.eventosDesfasados.get(id);
    if (desfasado) {
      this.eventosDesfasados.delete(id);
      return desfasado;
    }
    return super.obtenerEvento(id);
  }

  override async obtenerReserva(eventoId: string, sub: string) {
    if (this.reservasOcultas.delete(`${eventoId}#${sub}`)) return null;
    return super.obtenerReserva(eventoId, sub);
  }

  override async reservar(e: Evento, c: CuentaAutorizada, tipo: TipoReserva, ahora: Date): Promise<ResultadoReserva> {
    const r = await super.reservar(e, c, tipo, ahora);
    this.causas.push(r.ok ? 'OK' : r.causa);
    return r;
  }
}

let cliente: DynamoDBClient;
let doc: DynamoDBDocumentClient;
let repo: RepositorioObservado;
let servidor: ServerType | undefined;
let base: string;
let hash: HashLocal;

interface Sesion {
  sub: string;
  token: string;
}

interface Respuesta {
  estado: number;
  cuerpo: Record<string, any>;
}

async function pedir(ruta: string, init: { metodo?: string; token?: string; cuerpo?: unknown } = {}): Promise<Respuesta> {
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

const reservarHttp = (eventoId: string, s: Sesion) => pedir(`/eventos/${eventoId}/reservas`, { token: s.token, cuerpo: {} });

/** Crea la Cuenta (Registro_Cuenta + credencial local) e inicia sesión por HTTP. */
async function crearSesion(universidad: Universidad, extra: Partial<RegistroCuenta> = {}): Promise<Sesion> {
  const sub = `sub-${universidad.toLowerCase()}-${randomUUID()}`;
  const correo = `${sub}@${universidad.toLowerCase()}.demo.test`;
  const cuenta: RegistroCuenta = {
    sub,
    correo,
    nombre: 'Nombre',
    apellido: 'Ficticio',
    universidad,
    rol: 'ESTUDIANTE',
    carrera: 'Carrera Demo',
    intereses: [],
    esDemo: true,
    creadoPorRegistro: false,
    ...extra,
  };
  await doc.send(new PutCommand({ TableName: config.tabla, Item: cuentaAItem(cuenta) }));
  await doc.send(new PutCommand({ TableName: config.tabla, Item: credLocalAItem(correo, sub, hash.hash, hash.sal, true) }));
  const r = await pedir('/local/auth/login', { cuerpo: { correo, contrasena: CONTRASENA } });
  expect(r.estado, 'login de la cuenta de prueba').toBe(200);
  return { sub, token: r.cuerpo.token as string };
}

/** `n` estudiantes alternando entre las universidades indicadas. */
const crearEstudiantes = (universidades: readonly Universidad[], n: number) =>
  Promise.all(Array.from({ length: n }, (_, i) => crearSesion(universidades[i % universidades.length]!)));

const DIA_MS = 24 * 60 * 60 * 1000;

/** Evento ESPOL futuro (dentro de 7 días respecto del reloj real de la API). */
function nuevoEvento(cambios: Partial<Evento> = {}): Evento {
  const inicio = new Date(Date.now() + 7 * DIA_MS);
  return {
    id: randomUUID(),
    titulo: 'Taller de concurrencia',
    descripcion: 'Evento de prueba de concurrencia.',
    facilitador: { nombre: 'Facilitador Demo', resena: '' },
    inicio,
    fin: new Date(inicio.getTime() + 2 * 60 * 60 * 1000),
    modalidad: 'PRESENCIAL',
    sede: { campus: 'Campus Demo', lugar: 'Aula 1' },
    instrucciones: 'Presentar la reserva en la entrada.',
    aforo: 10,
    politica: 'PUBLICO_GENERAL',
    invitadas: [],
    cupoExterno: 4,
    clubId: CLUB_ESPOL,
    universidadAnfitriona: 'ESPOL',
    esDemo: true,
    ...cambios,
  };
}

/**
 * Crea el evento y le añade reservas previas por el repositorio (transacción real), de modo que
 * los contadores del ítem META coinciden con los ítems RES#.
 */
async function eventoConReservasPrevias(e: Evento, previas: { internas: number; externas: number }): Promise<void> {
  await repo.crearEvento(e);
  const ahora = new Date();
  const previa = (prefijo: string, universidad: Universidad, tipo: TipoReserva) =>
    repo.reservar(e, { sub: `${prefijo}-${randomUUID()}`, universidad, rol: 'ESTUDIANTE' }, tipo, ahora);
  // Secuenciales para no depender aquí de los reintentos que se están probando.
  for (let i = 0; i < previas.internas; i++) expect((await previa('previa-int', 'ESPOL', 'INTERNA')).ok).toBe(true);
  for (let i = 0; i < previas.externas; i++) expect((await previa('previa-ext', 'UCSG', 'EXTERNA')).ok).toBe(true);
}

/** Ítem META y todos los ítems RES# del evento, con lectura consistente. */
async function particion(eventoId: string) {
  const items: Record<string, any>[] = [];
  let inicio: Record<string, unknown> | undefined;
  do {
    const r = await doc.send(
      new QueryCommand({
        TableName: config.tabla,
        KeyConditionExpression: 'PK = :pk',
        ExpressionAttributeValues: { ':pk': clave.evento(eventoId).PK },
        ConsistentRead: true,
        ExclusiveStartKey: inicio,
      }),
    );
    items.push(...(r.Items ?? []));
    inicio = r.LastEvaluatedKey;
  } while (inicio);
  const meta = items.find((i) => i.SK === 'META');
  const reservas = items.filter((i) => String(i.SK).startsWith('RES#')).sort((a, b) => (a.SK < b.SK ? -1 : 1));
  return { meta, reservas };
}

/** Cuenta las respuestas por `estado codigo` (errores) o `estado tipo` (201). */
function resumen(respuestas: Respuesta[]): Record<string, number> {
  const r: Record<string, number> = {};
  for (const { estado, cuerpo } of respuestas) {
    const k = `${estado} ${estado === 201 ? cuerpo.reserva?.tipo : cuerpo?.codigo}`;
    r[k] = (r[k] ?? 0) + 1;
  }
  return r;
}

/**
 * Resultado de cada transacción por caso (OK, CONDICION_EVENTO, DUPLICADA, CONFLICTO), para el
 * informe final: muestra cuántas solicitudes llegaron a competir en DynamoDB Local.
 */
const causasPorCaso: Record<string, Record<string, number>> = {};
function registrarCausas(caso: string, desde: number): void {
  const cuenta: Record<string, number> = {};
  for (const c of repo.causas.slice(desde)) cuenta[c] = (cuenta[c] ?? 0) + 1;
  causasPorCaso[caso] = cuenta;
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
  cliente = crearClienteDynamo(config, { maxAttempts: 1 });
  await crearTablaSiNoExiste(cliente, config.tabla);
  doc = crearClienteDocumento(cliente);
  repo = new RepositorioObservado(doc, config.tabla);
  // Un solo hash para todas las cuentas de prueba: el login verifica cada una con scrypt igualmente.
  hash = await hashearContrasena(CONTRASENA);

  const reloj = () => new Date();
  const identidad = crearIdentidadLocal({ credenciales: repo, reloj, env: ENV_LOCAL });
  const app = createApp({
    repo,
    identidad: identidad.resolver,
    rutasIdentidadLocal: identidad.rutas,
    reloj,
    log: () => undefined,
    origenWeb: ORIGEN,
    // Sin `esperarReintento`: se usa la espera aleatoria real de 20–200 ms.
  });
  const r = await escuchar(app);
  servidor = r.servidor;
  base = `http://127.0.0.1:${r.puerto}`;
});

afterAll(async () => {
  if (servidor) await cerrar(servidor);
  if (cliente) {
    await borrarTabla(cliente, config.tabla).catch(() => undefined);
    cliente.destroy();
  }
  if (Object.keys(causasPorCaso).length > 0) {
    console.info(`[concurrencia] transacciones por caso: ${JSON.stringify(causasPorCaso)}`);
  }
});

describe('Concurrencia de reservas por HTTP contra DynamoDB Local', () => {
  it.each([
    { K: 1, politica: 'PUBLICO_GENERAL' as const, invitadas: [] as Universidad[] },
    { K: 3, politica: 'INVITADAS' as const, invitadas: ['UG', 'UCSG'] as Universidad[] },
  ])(
    'R9.2 R18.3 $K cupos externos libres y 10 externos simultáneos ($politica): exactamente $K reservas y el resto CUPOS_EXTERNOS_AGOTADOS',
    async ({ K, politica, invitadas }) => {
      const capacidad = 4;
      const internasPrevias = 2;
      const e = nuevoEvento({ politica, invitadas, cupoExterno: capacidad });
      await eventoConReservasPrevias(e, { internas: internasPrevias, externas: capacidad - K });
      const estudiantes = await crearEstudiantes(['UG', 'UCSG'], N);
      const desde = repo.causas.length;

      const respuestas = await Promise.all(estudiantes.map((s) => reservarHttp(e.id, s)));
      registrarCausas(`externos K=${K}`, desde);

      expect(resumen(respuestas)).toEqual({ '201 EXTERNA': K, '409 CUPOS_EXTERNOS_AGOTADOS': N - K });
      const { meta, reservas } = await particion(e.id);
      expect(meta).toMatchObject({ reservasExternas: capacidad, reservasInternas: internasPrevias });
      expect(reservas.filter((r) => r.tipo === 'EXTERNA')).toHaveLength(capacidad);
      expect(reservas.filter((r) => r.tipo === 'INTERNA')).toHaveLength(internasPrevias);
      // Cada 201 tiene su RES#, y ningún rechazado lo tiene.
      const conReserva = new Set(reservas.map((r) => r.sub));
      estudiantes.forEach((s, i) => expect(conReserva.has(s.sub)).toBe(respuestas[i]!.estado === 201));
    },
  );

  it.each([{ K: 1 }, { K: 3 }])(
    'R9.2 $K cupos internos libres y 10 internos simultáneos: exactamente $K reservas y el resto CUPOS_INTERNOS_AGOTADOS',
    async ({ K }) => {
      const e = nuevoEvento({ aforo: 10, cupoExterno: 2 });
      const capacidadInterna = 8;
      const externasPrevias = 1;
      await eventoConReservasPrevias(e, { internas: capacidadInterna - K, externas: externasPrevias });
      const previas = await particion(e.id);
      const subsPrevios = new Set(previas.reservas.map((r) => r.sub as string));
      const estudiantes = await crearEstudiantes(['ESPOL'], N);
      const desde = repo.causas.length;

      const respuestas = await Promise.all(estudiantes.map((s) => reservarHttp(e.id, s)));
      registrarCausas(`internos K=${K}`, desde);

      expect(resumen(respuestas)).toEqual({ '201 INTERNA': K, '409 CUPOS_INTERNOS_AGOTADOS': N - K });
      const { meta, reservas } = await particion(e.id);
      expect(meta).toMatchObject({ reservasInternas: capacidadInterna, reservasExternas: externasPrevias });
      expect(reservas.filter((r) => r.tipo === 'INTERNA')).toHaveLength(capacidadInterna);
      expect(reservas.filter((r) => r.tipo === 'EXTERNA')).toHaveLength(externasPrevias);
      // La reserva externa previa sigue intacta.
      expect(reservas.filter((r) => r.tipo === 'EXTERNA')).toEqual(previas.reservas.filter((r) => r.tipo === 'EXTERNA'));
      // Los ítems RES# nuevos son exactamente los de los ganadores (los que recibieron 201).
      const ganadores = estudiantes.filter((_, i) => respuestas[i]!.estado === 201).map((s) => s.sub).sort();
      const nuevos = reservas.map((r) => r.sub as string).filter((sub) => !subsPrevios.has(sub)).sort();
      expect(nuevos).toEqual(ganadores);
      expect(nuevos).toHaveLength(K);
    },
  );

  it('R9.3 el mismo estudiante envía 5 solicitudes simultáneas: una sola reserva y el resto YA_RESERVADO', async () => {
    const e = nuevoEvento({ cupoExterno: 4 });
    await eventoConReservasPrevias(e, { internas: 1, externas: 1 });
    const est = await crearSesion('UG');
    const desde = repo.causas.length;

    const respuestas = await Promise.all(Array.from({ length: 5 }, () => reservarHttp(e.id, est)));
    registrarCausas('mismo estudiante x5', desde);

    expect(resumen(respuestas)).toEqual({ '201 EXTERNA': 1, '409 YA_RESERVADO': 4 });
    const { meta, reservas } = await particion(e.id);
    expect(meta).toMatchObject({ reservasExternas: 2, reservasInternas: 1 });
    expect(reservas.filter((r) => r.sub === est.sub)).toHaveLength(1);
    expect(reservas).toHaveLength(3);
  });

  it('R11.7 cinco marcas de asistencia simultáneas por HTTP registran una sola Asistencia', async () => {
    const e = nuevoEvento();
    await repo.crearEvento(e);
    const [org, est] = await Promise.all([
      crearSesion('ESPOL', { rol: 'ORGANIZADOR', clubId: CLUB_ESPOL, carrera: undefined }),
      crearSesion('UCSG'),
    ]);
    expect((await reservarHttp(e.id, est)).estado).toBe(201);
    const ruta = `/club/eventos/${e.id}/reservas/${encodeURIComponent(est.sub)}/asistencia`;

    const respuestas = await Promise.all(Array.from({ length: 5 }, () => pedir(ruta, { metodo: 'PUT', token: org.token })));

    expect(respuestas.map((r) => r.estado)).toEqual([200, 200, 200, 200, 200]);
    expect(respuestas.filter((r) => r.cuerpo.cambiado === true)).toHaveLength(1);
    expect(respuestas.filter((r) => r.cuerpo.cambiado === false)).toHaveLength(4);
    const marca = respuestas.find((r) => r.cuerpo.cambiado === true)!.cuerpo.asistencia as string;
    for (const r of respuestas) expect(r.cuerpo.asistencia).toBe(marca);

    const { reservas } = await particion(e.id);
    expect(reservas).toEqual([expect.objectContaining({ sub: est.sub, asistenciaEn: marca })]);
    const panel = await pedir(`/club/eventos/${e.id}/reservas`, { token: org.token });
    expect(panel.estado).toBe(200);
    expect(panel.cuerpo.conteos).toMatchObject({ ofrecidos: 4, reservasExternas: 1, asistenciasExternas: 1 });
    expect(panel.cuerpo.conteos.porUniversidad.UCSG).toEqual({ reservas: 1, asistencias: 1 });
    expect(panel.cuerpo.reservas).toEqual([expect.objectContaining({ reservaId: est.sub, asistencia: marca })]);
  });

  it('R9.5 una transacción de reserva rechazada por bolsa llena no deja cambios en el evento ni en sus reservas', async () => {
    const e = nuevoEvento({ cupoExterno: 1 });
    await repo.crearEvento(e);
    const desfasado = await repo.obtenerEvento(e.id);
    expect(desfasado).toMatchObject({ reservasExternas: 0 });
    // Llena la bolsa externa después de la lectura desfasada.
    const previa = await repo.reservar(e, { sub: `previa-ext-${randomUUID()}`, universidad: 'UG', rol: 'ESTUDIANTE' }, 'EXTERNA', new Date());
    expect(previa.ok).toBe(true);
    const est = await crearSesion('UCSG');
    const antes = await particion(e.id);
    const desde = repo.causas.length;

    // La API evalúa con el evento desfasado (bolsa libre) e intenta la transacción, que DynamoDB rechaza.
    repo.desfasarEventoUnaVez(desfasado!);
    const r = await reservarHttp(e.id, est);

    expect(repo.causas.slice(desde)).toEqual(['CONDICION_EVENTO']);
    expect(r.estado).toBe(409);
    expect(r.cuerpo.codigo).toBe('CUPOS_EXTERNOS_AGOTADOS');
    expect(await particion(e.id)).toEqual(antes);
  });

  it('R9.5 una transacción de reserva rechazada por duplicado no deja cambios en el evento ni en sus reservas', async () => {
    const e = nuevoEvento({ cupoExterno: 3 });
    await repo.crearEvento(e);
    const est = await crearSesion('UG');
    expect((await reservarHttp(e.id, est)).estado).toBe(201);
    const antes = await particion(e.id);
    const desde = repo.causas.length;

    // La API no ve la reserva propia (lectura ocultada una vez) e intenta la transacción, que DynamoDB rechaza.
    repo.ocultarReservaUnaVez(e.id, est.sub);
    const r = await reservarHttp(e.id, est);

    expect(repo.causas.slice(desde)).toEqual(['DUPLICADA']);
    expect(r.estado).toBe(409);
    expect(r.cuerpo.codigo).toBe('YA_RESERVADO');
    expect(await particion(e.id)).toEqual(antes);
    expect(antes.meta).toMatchObject({ reservasExternas: 1, reservasInternas: 0 });
  });
});
