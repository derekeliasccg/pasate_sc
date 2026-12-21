import {
  BatchGetCommand,
  GetCommand,
  PutCommand,
  QueryCommand,
  TransactWriteCommand,
  type DynamoDBDocumentClient,
} from '@aws-sdk/lib-dynamodb';
import {
  capacidadDeBolsa,
  type Club,
  type CuentaAutorizada,
  type Evento,
  type RegistroCuenta,
  type Reserva,
  type TipoReserva,
} from '@pasate/core';
import { configDynamoDesdeEntorno, crearClienteDocumento, crearClienteDynamo, type ConfigDynamo } from './config';
import {
  clave,
  eventoAItem,
  GSI1PK_EVENTOS,
  itemAClub,
  itemACuenta,
  itemAEvento,
  itemAReserva,
  reservaAItem,
  type ItemClub,
  type ItemCredLocal,
  type ItemCuenta,
  type ItemEvento,
  type ItemReserva,
} from './items';
import { INDICE_GSI1, INDICE_GSI2 } from './tabla';
import type { CredencialLocal, EventoConCupos, Repositorio, RepositorioCredLocal, ResultadoReserva } from './tipos';

const CAMPO_CONTADOR: Readonly<Record<TipoReserva, 'reservasInternas' | 'reservasExternas'>> = {
  INTERNA: 'reservasInternas',
  EXTERNA: 'reservasExternas',
};

interface MotivoCancelacion {
  Code?: string;
}

/** Máximo de claves por `BatchGetItem` que admite DynamoDB. */
export const LOTE_BATCH_GET = 100;
/** Llamadas por lote antes de rendirse si DynamoDB sigue devolviendo `UnprocessedKeys`. */
export const MAX_INTENTOS_BATCH_GET = 5;

/** Espera exponencial con variación aleatoria antes de reenviar `UnprocessedKeys`: 25–50, 50–100, 100–200… ms. */
function esperarUnprocessed(intento: number): Promise<void> {
  const base = 25 * 2 ** (intento - 1);
  return new Promise((resolve) => setTimeout(resolve, base + Math.floor(Math.random() * base)));
}

/** Repositorio sobre la tabla única de DynamoDB (o DynamoDB Local). */
export class RepositorioDynamo implements Repositorio, RepositorioCredLocal {
  constructor(
    private readonly doc: DynamoDBDocumentClient,
    private readonly tabla: string,
    /** Espera antes de reenviar `UnprocessedKeys`; las pruebas inyectan una que no espera. */
    private readonly esperarReintentoLote: (intento: number) => Promise<void> = esperarUnprocessed,
  ) {}

  /** Solo lo usa la Identidad_Local; en AWS no existen ítems `LOCALAUTH#`. */
  async obtenerCredLocal(correo: string): Promise<CredencialLocal | null> {
    const r = await this.doc.send(new GetCommand({ TableName: this.tabla, Key: clave.credLocal(correo) }));
    if (!r.Item) return null;
    const item = r.Item as ItemCredLocal;
    return { sub: item.sub, hash: item.hash, sal: item.sal };
  }

  async obtenerCuenta(sub: string): Promise<RegistroCuenta | null> {
    const r = await this.doc.send(new GetCommand({ TableName: this.tabla, Key: clave.cuenta(sub) }));
    return r.Item ? itemACuenta(r.Item as ItemCuenta) : null;
  }

  async obtenerClub(id: string): Promise<Club | null> {
    const r = await this.doc.send(new GetCommand({ TableName: this.tabla, Key: clave.club(id) }));
    return r.Item ? itemAClub(r.Item as ItemClub) : null;
  }

  async crearEvento(e: Evento): Promise<void> {
    await this.doc.send(
      new PutCommand({
        TableName: this.tabla,
        Item: eventoAItem(e),
        ConditionExpression: 'attribute_not_exists(PK)',
      }),
    );
  }

  async obtenerEvento(id: string): Promise<EventoConCupos | null> {
    // Lectura consistente: la API relee el evento tras una transacción cancelada.
    const r = await this.doc.send(
      new GetCommand({ TableName: this.tabla, Key: clave.evento(id), ConsistentRead: true }),
    );
    return r.Item ? itemAEvento(r.Item as ItemEvento) : null;
  }

  async listarEventos(): Promise<EventoConCupos[]> {
    const eventos: EventoConCupos[] = [];
    let inicio: Record<string, unknown> | undefined;
    do {
      const r = await this.doc.send(
        new QueryCommand({
          TableName: this.tabla,
          IndexName: INDICE_GSI1,
          KeyConditionExpression: 'GSI1PK = :pk',
          ExpressionAttributeValues: { ':pk': GSI1PK_EVENTOS },
          ScanIndexForward: true,
          ExclusiveStartKey: inicio,
        }),
      );
      for (const item of r.Items ?? []) eventos.push(itemAEvento(item as ItemEvento));
      inicio = r.LastEvaluatedKey;
    } while (inicio);
    return eventos;
  }

  async obtenerReserva(eventoId: string, sub: string): Promise<Reserva | null> {
    // Lectura consistente: decide YA_RESERVADO antes de la transacción y al reevaluar.
    const r = await this.doc.send(
      new GetCommand({ TableName: this.tabla, Key: clave.reserva(eventoId, sub), ConsistentRead: true }),
    );
    return r.Item ? itemAReserva(r.Item as ItemReserva) : null;
  }

  async listarIdsEventosReservados(sub: string): Promise<string[]> {
    // GSI2 `USER#sub` solo contiene Reservas (los eventos usan `CLUB#…`). Lectura eventual:
    // solo alimenta la elegibilidad del catálogo; la reserva vuelve a comprobarlo con consistencia.
    const ids: string[] = [];
    let inicio: Record<string, unknown> | undefined;
    do {
      const r = await this.doc.send(
        new QueryCommand({
          TableName: this.tabla,
          IndexName: INDICE_GSI2,
          KeyConditionExpression: 'GSI2PK = :pk',
          ExpressionAttributeValues: { ':pk': `USER#${sub}` },
          ProjectionExpression: 'eventoId',
          ExclusiveStartKey: inicio,
        }),
      );
      for (const item of r.Items ?? []) ids.push((item as Pick<ItemReserva, 'eventoId'>).eventoId);
      inicio = r.LastEvaluatedKey;
    } while (inicio);
    return ids;
  }

  async listarReservasDeEstudiante(sub: string): Promise<Reserva[]> {
    // GSI2 `USER#sub` solo contiene Reservas, ordenadas por GSI2SK `<inicioISO>#<eventoId>`.
    // El índice proyecta todos los atributos, así que la Reserva sale completa sin otra lectura.
    const reservas: Reserva[] = [];
    let inicio: Record<string, unknown> | undefined;
    do {
      const r = await this.doc.send(
        new QueryCommand({
          TableName: this.tabla,
          IndexName: INDICE_GSI2,
          KeyConditionExpression: 'GSI2PK = :pk',
          ExpressionAttributeValues: { ':pk': `USER#${sub}` },
          ScanIndexForward: true,
          ExclusiveStartKey: inicio,
        }),
      );
      for (const item of r.Items ?? []) reservas.push(itemAReserva(item as ItemReserva));
      inicio = r.LastEvaluatedKey;
    } while (inicio);
    return reservas;
  }

  async obtenerEventos(ids: readonly string[]): Promise<EventoConCupos[]> {
    const unicos = [...new Set(ids)];
    const eventos: EventoConCupos[] = [];
    for (let i = 0; i < unicos.length; i += LOTE_BATCH_GET) {
      let pendientes: Record<string, unknown>[] = unicos.slice(i, i + LOTE_BATCH_GET).map((id) => clave.evento(id));
      for (let intento = 1; pendientes.length > 0; intento++) {
        if (intento > MAX_INTENTOS_BATCH_GET) {
          throw new Error(`BatchGetItem dejó ${pendientes.length} claves sin procesar tras ${MAX_INTENTOS_BATCH_GET} intentos.`);
        }
        if (intento > 1) await this.esperarReintentoLote(intento - 1);
        // Lectura consistente: el evento de una reserva recién creada no debe faltar en Mis reservas.
        // GSI2 sigue siendo eventualmente consistente; la web reconsulta si falta una reserva reciente.
        const r = await this.doc.send(
          new BatchGetCommand({ RequestItems: { [this.tabla]: { Keys: pendientes, ConsistentRead: true } } }),
        );
        for (const item of r.Responses?.[this.tabla] ?? []) eventos.push(itemAEvento(item as ItemEvento));
        pendientes = r.UnprocessedKeys?.[this.tabla]?.Keys ?? [];
      }
    }
    return eventos;
  }

  async reservar(e: Evento, c: CuentaAutorizada, tipo: TipoReserva, ahora: Date): Promise<ResultadoReserva> {
    const reserva: Reserva = {
      eventoId: e.id,
      sub: c.sub,
      universidadEstudiante: c.universidad,
      universidadAnfitriona: e.universidadAnfitriona,
      tipo,
      creadaEn: ahora,
      esDemo: false,
    };
    try {
      await this.doc.send(
        new TransactWriteCommand({
          TransactItems: [
            {
              // 1. Sin Reserva previa del mismo estudiante en el evento (Req. 8.6, 9.3).
              Put: {
                TableName: this.tabla,
                Item: reservaAItem(reserva, e.inicio),
                ConditionExpression: 'attribute_not_exists(PK)',
              },
            },
            {
              // 2. Solo la bolsa que corresponde, con cupo y antes del inicio (Req. 8.13, 9.1, 9.4).
              Update: {
                TableName: this.tabla,
                Key: clave.evento(e.id),
                UpdateExpression: 'SET #contador = #contador + :uno',
                ConditionExpression: 'attribute_exists(PK) AND #contador < :capacidad AND #inicio > :ahora',
                ExpressionAttributeNames: { '#contador': CAMPO_CONTADOR[tipo], '#inicio': 'inicio' },
                ExpressionAttributeValues: {
                  ':uno': 1,
                  ':capacidad': capacidadDeBolsa(e, tipo),
                  ':ahora': ahora.toISOString(),
                },
              },
            },
          ],
        }),
      );
      return { ok: true, reserva };
    } catch (error) {
      const causa = causaDeCancelacion(error);
      if (causa) return { ok: false, causa };
      throw error;
    }
  }
}

/**
 * Traduce la cancelación de la transacción. El orden de `CancellationReasons` sigue el de
 * `TransactItems`: [0] es el `Put` de la reserva y [1] el `Update` del evento.
 */
function causaDeCancelacion(error: unknown): 'DUPLICADA' | 'CONDICION_EVENTO' | 'CONFLICTO' | null {
  if (!(error instanceof Error)) return null;
  if (error.name === 'TransactionConflictException') return 'CONFLICTO';
  if (error.name !== 'TransactionCanceledException') return null;
  const motivos = ((error as { CancellationReasons?: MotivoCancelacion[] }).CancellationReasons ?? []).map(
    (m) => m.Code,
  );
  if (motivos[0] === 'ConditionalCheckFailed') return 'DUPLICADA';
  if (motivos[1] === 'ConditionalCheckFailed') return 'CONDICION_EVENTO';
  if (motivos.includes('TransactionConflict')) return 'CONFLICTO';
  return null;
}

/** Crea el repositorio con la configuración de las variables de entorno o la indicada. */
export function crearRepositorioDynamo(config: ConfigDynamo = configDynamoDesdeEntorno()): RepositorioDynamo {
  return new RepositorioDynamo(crearClienteDocumento(crearClienteDynamo(config)), config.tabla);
}
