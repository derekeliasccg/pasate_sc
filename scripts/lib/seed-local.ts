// Escritura y restablecimiento del Demo_Seed en DynamoDB Local (Req. 4.1–4.11).
// Los ítems se construyen con `@pasate/api/items`, el mismo formato que usa la API.
import { BatchWriteCommand, PutCommand, ScanCommand, type DynamoDBDocumentClient } from '@aws-sdk/lib-dynamodb';
import {
  clubAItem,
  contadorRegistrosAItem,
  credLocalAItem,
  cuentaAItem,
  eventoAItem,
  reservaAItem,
  type ItemClub,
  type ItemContador,
  type ItemCredLocal,
  type ItemCuenta,
  type ItemEvento,
  type ItemReserva,
} from '@pasate/api/items';
import { hashearContrasena } from '@pasate/api/hashLocal';
import { crearDatosDemo, type DatosDemo } from '../datos-demo';
import { validarContrasenaDemo } from './cli';

export type ItemSeed = ItemClub | ItemCuenta | ItemCredLocal | ItemEvento | ItemReserva | ItemContador;
type Item = ItemSeed;
type Clave = { PK: string; SK: string };

const LOTE = 25;
const MAX_REINTENTOS = 8;

export interface OpcionesSeed {
  ahora: Date;
  /** Contraseña de las Cuentas_Demo en la Identidad_Local. Solo se guarda su hash. */
  contrasena: string;
}

export interface ResumenSeed {
  clubes: number;
  cuentas: number;
  eventos: number;
  reservas: number;
  items: number;
}

/** Ítems de datos del seed, sin credenciales: clubes, cuentas, eventos, reservas y contador de registros. */
export function itemsDeDatos(datos: DatosDemo): Array<Exclude<Item, ItemCredLocal>> {
  const inicioDe = new Map(datos.eventos.map((e) => [e.id, e.inicio]));
  return [
    ...datos.clubes.map(clubAItem),
    ...datos.cuentas.map(cuentaAItem),
    ...datos.eventos.map((e) => eventoAItem(e, { reservasInternas: e.reservasInternas, reservasExternas: e.reservasExternas })),
    ...datos.reservas.map((r) => {
      const inicio = inicioDe.get(r.eventoId);
      if (!inicio) throw new Error(`La reserva demo apunta a un evento inexistente: ${r.eventoId}`);
      return reservaAItem(r, inicio);
    }),
    // Ninguna Cuenta creada por registro en el estado inicial (Tope_Registros).
    contadorRegistrosAItem(0),
  ];
}

/** Ítems del seed local: los de {@link itemsDeDatos} más las credenciales de la Identidad_Local. */
export async function itemsDelSeed(datos: DatosDemo, contrasena: string): Promise<Item[]> {
  const credenciales = await Promise.all(
    datos.cuentas.map(async (c) => {
      const { hash, sal } = await hashearContrasena(contrasena);
      return credLocalAItem(c.correo, c.sub, hash, sal, true);
    }),
  );
  return [...itemsDeDatos(datos), ...credenciales];
}

export const claveTexto = (c: Clave) => `${c.PK}\u0000${c.SK}`;

/** Claves de todos los ítems de la tabla (lectura consistente, paginada). */
export async function listarClaves(doc: DynamoDBDocumentClient, tabla: string): Promise<Clave[]> {
  const claves: Clave[] = [];
  let inicio: Record<string, unknown> | undefined;
  do {
    const r = await doc.send(
      new ScanCommand({
        TableName: tabla,
        ProjectionExpression: '#pk, #sk',
        ExpressionAttributeNames: { '#pk': 'PK', '#sk': 'SK' },
        ConsistentRead: true,
        ExclusiveStartKey: inicio,
      }),
    );
    for (const item of r.Items ?? []) claves.push({ PK: String(item.PK), SK: String(item.SK) });
    inicio = r.LastEvaluatedKey;
  } while (inicio);
  return claves;
}

export type SolicitudLote = { PutRequest: { Item: Item } } | { DeleteRequest: { Key: Clave } };
type Solicitud = SolicitudLote;

/**
 * `BatchWriteItem` en lotes de 25. Reintenta los `UnprocessedItems` con espera exponencial
 * (hasta 8 intentos por lote). Los `PutRequest` no llevan condición: sobrescriben el ítem.
 */
export async function escribirLotes(doc: DynamoDBDocumentClient, tabla: string, solicitudes: Solicitud[]): Promise<void> {
  for (let i = 0; i < solicitudes.length; i += LOTE) {
    let pendientes = solicitudes.slice(i, i + LOTE);
    for (let intento = 0; pendientes.length > 0; intento++) {
      if (intento >= MAX_REINTENTOS) throw new Error(`DynamoDB no procesó todos los ítems del lote en la tabla ${tabla}.`);
      if (intento > 0) await new Promise((r) => setTimeout(r, 50 * 2 ** intento));
      const r = await doc.send(new BatchWriteCommand({ RequestItems: { [tabla]: pendientes } }));
      pendientes = (r.UnprocessedItems?.[tabla] ?? []) as Solicitud[];
    }
  }
}

/**
 * Escribe los ítems del seed. Todos se sobrescriben con `BatchWriteItem` salvo el contador del
 * Tope_Registros, que solo se crea si falta (`PutItem` con `attribute_not_exists(PK)`): el
 * Disparador_Preregistro lo incrementa al admitir cada alta, y bajarlo a 0 sin borrar esas
 * Cuentas permitiría superar el tope. El restablecimiento vacía la tabla antes, así que ahí el
 * contador vuelve a 0.
 */
export async function escribirItemsSeed(doc: DynamoDBDocumentClient, tabla: string, items: readonly Item[]): Promise<void> {
  await escribirLotes(
    doc,
    tabla,
    items.filter((i) => i.entidad !== 'CONTADOR').map((Item) => ({ PutRequest: { Item } })),
  );
  for (const Item of items.filter((i) => i.entidad === 'CONTADOR')) {
    try {
      await doc.send(new PutCommand({ TableName: tabla, Item, ConditionExpression: 'attribute_not_exists(PK)' }));
    } catch (e) {
      if (!(e instanceof Error && e.name === 'ConditionalCheckFailedException')) throw e;
    }
  }
}

/** Borra todos los ítems de la tabla. */
export async function vaciarTabla(doc: DynamoDBDocumentClient, tabla: string): Promise<number> {
  const claves = await listarClaves(doc, tabla);
  await escribirLotes(
    doc,
    tabla,
    claves.map((Key) => ({ DeleteRequest: { Key } })),
  );
  return claves.length;
}

/**
 * Escribe el Demo_Seed (`npm run seed:local`). Idempotente: sobrescribe cada ítem del seed
 * con su estado inicial (perfiles, asistencias de las reservas demo, contadores de los eventos y
 * credenciales locales), crea el contador del Tope_Registros solo si falta y nunca borra nada.
 *
 * Si la tabla tiene ítems que no son del seed (cuentas registradas, reservas, eventos o
 * credenciales creadas después), se detiene sin escribir ni borrar: sobrescribir los
 * contadores de los eventos dejaría cupos incoherentes con las reservas guardadas.
 * Para volver al estado inicial en ese caso está `restablecer` (`npm run reset:local`).
 */
export async function sembrar(doc: DynamoDBDocumentClient, tabla: string, opciones: OpcionesSeed): Promise<ResumenSeed> {
  // Antes de tocar la tabla: una contraseña que el login rechaza dejaría las cuentas sin acceso.
  validarContrasenaDemo(opciones.contrasena);
  const datos = crearDatosDemo(opciones.ahora);
  const items = await itemsDelSeed(datos, opciones.contrasena);
  const delSeed = new Set(items.map(claveTexto));
  const ajenos = (await listarClaves(doc, tabla)).filter((c) => !delSeed.has(claveTexto(c)));
  if (ajenos.length > 0) {
    throw new Error(
      `La tabla ${tabla} tiene ${ajenos.length} ítems que no son del seed (reservas, eventos o cuentas nuevas). ` +
        'Para volver al estado inicial usa `npm run reset:local`.',
    );
  }
  await escribirItemsSeed(doc, tabla, items);
  return {
    clubes: datos.clubes.length,
    cuentas: datos.cuentas.length,
    eventos: datos.eventos.length,
    reservas: datos.reservas.length,
    items: items.length,
  };
}

/**
 * Restablece el estado inicial (Req. 4.11, `npm run reset:local`): borra todos los ítems de
 * la tabla local (cuentas registradas, Registros_Cuenta, reservas, asistencias, eventos,
 * credenciales locales y contadores) y vuelve a escribir el seed. La tabla local solo guarda
 * datos de Pásate, así que el resultado es exactamente el dataset demo.
 */
export async function restablecer(
  doc: DynamoDBDocumentClient,
  tabla: string,
  opciones: OpcionesSeed,
): Promise<ResumenSeed & { borrados: number }> {
  // Se valida antes de vaciar la tabla para no dejarla sin datos demo.
  validarContrasenaDemo(opciones.contrasena);
  const borrados = await vaciarTabla(doc, tabla);
  const resumen = await sembrar(doc, tabla, opciones);
  return { ...resumen, borrados };
}
