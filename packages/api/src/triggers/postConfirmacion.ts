// Disparador_Postconfirmacion de Cognito (Req. 2.5, 2.11).
// Solo para `PostConfirmation_ConfirmSignUp`: crea el Registro_Cuenta con Rol ESTUDIANTE y la
// Universidad del dominio (`registroDesdeAutoRegistro` del core) con un `PutItem` condicional
// `attribute_not_exists(PK)`: nunca sobrescribe una cuenta existente (p. ej. un organizador del
// seed) y repetirlo sobre la misma cuenta no duplica nada.
//
// No toca el contador del Tope_Registros: la plaza ya se consumió de forma atómica en el
// Disparador_Preregistro (revisión de Codex 9.1). Repetir esta confirmación no cambia el contador.
//
// Cuenta confirmada sin Registro_Cuenta: ante errores transitorios de DynamoDB (además de los
// reintentos del SDK) se reintenta hasta `MAX_REINTENTOS_REGISTRO` veces; si aun así no se puede
// escribir, se registra un log sin datos personales y se relanza el error, para que Cognito
// devuelva el fallo al cliente y la alarma de errores de Lambda avise. Caso residual: Cognito ya
// confirmó la Cuenta antes de invocar este disparador, así que queda una Cuenta sin
// Registro_Cuenta; la Pasate_API le responde 403 `CUENTA_SIN_REGISTRO` y `npm run reset:aws`
// la borra (no es una Cuenta_Demo).
//
// Otros orígenes (p. ej. `PostConfirmation_ConfirmForgotPassword`) no hacen nada.
import { PutCommand, type DynamoDBDocumentClient } from '@aws-sdk/lib-dynamodb';
import { registroDesdeAutoRegistro, type RegistroCuenta } from '@pasate/core';
import { configDynamoDesdeEntorno, crearClienteDocumento, crearClienteDynamo } from '../repositorio/config';
import { cuentaAItem } from '../repositorio/items';
import { crearLoggerJson, hashSub, type Logger } from '../log';
import { esperarReintentoAleatorio } from '../reintentos';
import type { EventoPostConfirmacion } from './tipos';

/**
 * Reintentos ante errores transitorios después del primer intento. Pocos, porque Cognito espera
 * como máximo 5 segundos la respuesta del disparador.
 */
export const MAX_REINTENTOS_REGISTRO = 2;

export type ResultadoRegistroCuenta = 'CREADA' | 'EXISTENTE';

export interface DependenciasPostConfirmacion {
  registrarCuenta: (r: RegistroCuenta) => Promise<ResultadoRegistroCuenta>;
  log: Logger;
}

/** Errores de DynamoDB o de red que pueden desaparecer al repetir la misma escritura. */
const ERRORES_TRANSITORIOS = new Set([
  'ProvisionedThroughputExceededException',
  'ThrottlingException',
  'RequestLimitExceeded',
  'InternalServerError',
  'ServiceUnavailable',
  'TimeoutError',
  'RequestTimeout',
  'RequestTimeoutException',
]);

/** `true` si el error es transitorio: por nombre, por estado HTTP 5xx o porque el SDK lo marca como reintentable. */
export function esErrorTransitorio(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false;
  const e = error as { name?: unknown; $retryable?: unknown; $metadata?: { httpStatusCode?: unknown } };
  if (typeof e.name === 'string' && ERRORES_TRANSITORIOS.has(e.name)) return true;
  if (e.$retryable) return true;
  const estado = e.$metadata?.httpStatusCode;
  return typeof estado === 'number' && estado >= 500;
}

/**
 * Escribe el Registro_Cuenta con `attribute_not_exists(PK)`. La condición hace la escritura
 * idempotente, así que reintentarla tras un error transitorio es seguro: si el primer intento sí
 * llegó a escribir, el reintento devuelve `EXISTENTE`.
 */
export function registradorCuentaDynamo(
  doc: Pick<DynamoDBDocumentClient, 'send'>,
  tabla: string,
  esperar: () => Promise<void> = esperarReintentoAleatorio,
): (r: RegistroCuenta) => Promise<ResultadoRegistroCuenta> {
  return async (registro) => {
    const comando = new PutCommand({
      TableName: tabla,
      Item: cuentaAItem(registro),
      ConditionExpression: 'attribute_not_exists(PK)',
    });
    for (let intento = 0; ; intento++) {
      try {
        await doc.send(comando);
        return 'CREADA';
      } catch (error) {
        if (error instanceof Error && error.name === 'ConditionalCheckFailedException') return 'EXISTENTE';
        if (!esErrorTransitorio(error) || intento >= MAX_REINTENTOS_REGISTRO) throw error;
        await esperar();
      }
    }
  };
}

function atributo(evento: EventoPostConfirmacion, nombre: string): string {
  const valor = evento.request.userAttributes[nombre];
  if (typeof valor !== 'string' || valor.trim() === '') {
    // Solo el nombre del atributo, nunca su valor.
    throw new Error(`ATRIBUTOS_INCOMPLETOS: falta el atributo ${nombre}.`);
  }
  return valor;
}

export async function procesarPostConfirmacion(
  evento: EventoPostConfirmacion,
  deps: DependenciasPostConfirmacion,
): Promise<EventoPostConfirmacion> {
  const origen = evento.triggerSource;
  if (origen !== 'PostConfirmation_ConfirmSignUp') return evento;

  const sub = atributo(evento, 'sub');
  const base = { nivel: 'info', evento: 'disparador', disparador: 'POST_CONFIRMACION', origen, subHash: hashSub(sub) } as const;
  try {
    const registro = registroDesdeAutoRegistro(
      sub,
      atributo(evento, 'email'),
      atributo(evento, 'given_name'),
      atributo(evento, 'family_name'),
    );
    const resultado = await deps.registrarCuenta(registro);
    deps.log({ ...base, resultado });
  } catch (error) {
    // Cuenta confirmada sin Registro_Cuenta: solo el hash del sub y el nombre del error.
    deps.log({
      ...base,
      nivel: 'error',
      resultado: 'ERROR',
      tipoError: error instanceof Error ? error.name : typeof error,
    });
    throw error;
  }
  return evento;
}

// Dependencias reales: se crean una vez por contenedor de Lambda, en la primera invocación.
let dependencias: DependenciasPostConfirmacion | undefined;

function dependenciasDesdeEntorno(): DependenciasPostConfirmacion {
  if (!dependencias) {
    const config = configDynamoDesdeEntorno();
    const doc = crearClienteDocumento(crearClienteDynamo(config));
    dependencias = { registrarCuenta: registradorCuentaDynamo(doc, config.tabla), log: crearLoggerJson() };
  }
  return dependencias;
}

export const handler = (evento: EventoPostConfirmacion): Promise<EventoPostConfirmacion> =>
  procesarPostConfirmacion(evento, dependenciasDesdeEntorno());
