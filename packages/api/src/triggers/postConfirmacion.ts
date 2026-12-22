// Disparador_Postconfirmacion de Cognito (Req. 2.5, 2.11).
// Solo para `PostConfirmation_ConfirmSignUp`: crea el Registro_Cuenta con Rol ESTUDIANTE y la
// Universidad del dominio (`registroDesdeAutoRegistro` del core) e incrementa el contador de
// registros, en una sola transacción:
//   [0] Put USER#sub / PERFIL con `attribute_not_exists(PK)`: nunca sobrescribe una cuenta
//       existente (p. ej. un organizador del seed con el mismo sub).
//   [1] Update COUNTER#REGISTROS / TOTAL con `ADD valor :uno`.
// Si la cuenta ya existía, la transacción se cancela entera: no se duplica ni sube el contador.
// Otros orígenes (p. ej. `PostConfirmation_ConfirmForgotPassword`) no hacen nada.
import { TransactWriteCommand, type DynamoDBDocumentClient } from '@aws-sdk/lib-dynamodb';
import { registroDesdeAutoRegistro, type RegistroCuenta } from '@pasate/core';
import { configDynamoDesdeEntorno, crearClienteDocumento, crearClienteDynamo } from '../repositorio/config';
import { clave, cuentaAItem } from '../repositorio/items';
import { crearLoggerJson, hashSub, type Logger } from '../log';
import { esperarReintentoAleatorio } from '../reintentos';
import type { EventoPostConfirmacion } from './tipos';

/** Reintentos ante `TransactionConflict` después del primer intento (como en la reserva). */
export const MAX_REINTENTOS_REGISTRO = 5;

export type ResultadoRegistroCuenta = 'CREADA' | 'EXISTENTE';

export interface DependenciasPostConfirmacion {
  registrarCuenta: (r: RegistroCuenta) => Promise<ResultadoRegistroCuenta>;
  log: Logger;
}

type MotivoCancelacion = { Code?: string };

function codigosCancelacion(error: unknown): string[] {
  if (!(error instanceof Error) || error.name !== 'TransactionCanceledException') return [];
  return ((error as { CancellationReasons?: MotivoCancelacion[] }).CancellationReasons ?? []).map((m) => m.Code ?? '');
}

function esConflicto(error: unknown): boolean {
  if (error instanceof Error && error.name === 'TransactionConflictException') return true;
  return codigosCancelacion(error).includes('TransactionConflict');
}

/**
 * Escribe el Registro_Cuenta y sube el contador en una transacción. Ante conflictos de
 * transacción (registros simultáneos sobre el mismo contador) reintenta con espera aleatoria.
 */
export function registradorCuentaDynamo(
  doc: DynamoDBDocumentClient,
  tabla: string,
  esperar: () => Promise<void> = esperarReintentoAleatorio,
): (r: RegistroCuenta) => Promise<ResultadoRegistroCuenta> {
  return async (registro) => {
    const comando = new TransactWriteCommand({
      TransactItems: [
        {
          Put: {
            TableName: tabla,
            Item: cuentaAItem(registro),
            ConditionExpression: 'attribute_not_exists(PK)',
          },
        },
        {
          Update: {
            TableName: tabla,
            Key: clave.contadorRegistros(),
            UpdateExpression: 'SET entidad = if_not_exists(entidad, :entidad) ADD valor :uno',
            ExpressionAttributeValues: { ':entidad': 'CONTADOR', ':uno': 1 },
          },
        },
      ],
    });
    for (let intento = 0; ; intento++) {
      try {
        await doc.send(comando);
        return 'CREADA';
      } catch (error) {
        if (codigosCancelacion(error)[0] === 'ConditionalCheckFailed') return 'EXISTENTE';
        if (!esConflicto(error) || intento >= MAX_REINTENTOS_REGISTRO) throw error;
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
