// Disparador_Preregistro de Cognito (Req. 2.2, 2.4, 2.13).
// - `PreSignUp_SignUp`: valida el correo con `validarCorreoAutoRegistro` del core (dominio
//   permitido y correo no reservado para una Cuenta_Demo, `CORREO_RESERVADO`) y, si pasa,
//   reserva una plaza del Tope_Registros con una sola escritura condicional y atómica sobre
//   `COUNTER#REGISTROS / TOTAL`. Si la plaza se reserva, confirma la Cuenta sin verificar el correo
//   (`autoConfirmUser`, nunca `autoVerifyEmail`).
// - `PreSignUp_AdminCreateUser` (seed): solo valida el dominio, así que admite los correos
//   reservados de las Cuentas_Demo; no autoconfirma ni consume plaza.
// - Otros orígenes: devuelve el evento sin cambios.
// Para rechazar, lanza `Error('<CODIGO>: <mensaje>')`; Cognito lo entrega a la web como
// `UserLambdaValidationException` con ese texto.
//
// Tope_Registros sin carreras (revisión de Codex 9.1). Leer el contador aquí e incrementarlo en
// la post-confirmación dejaba una ventana: con 299 de 300, dos altas simultáneas leían 299 y
// terminaban en 301. Ahora la plaza se consume aquí con
//   SET valor = if_not_exists(valor, 0) + 1   si   attribute_not_exists(valor) OR valor < tope
// y DynamoDB serializa las escrituras sobre un mismo ítem, así que el contador nunca supera el tope.
// La post-confirmación ya no toca el contador.
//
// Consecuencia aceptada: el contador cuenta altas ADMITIDAS por este disparador, no Cuentas
// confirmadas. Si Cognito rechaza el alta después de este disparador (Cognito no documenta si
// valida la política de contraseña o el correo duplicado antes o después de invocarlo, así que se
// asume lo peor) o la post-confirmación falla, esa plaza queda consumida. Es el lado seguro para
// una demo: se puede perder alguna plaza, nunca superar el tope. Validar el formulario en la web
// antes de llamar a Cognito reduce esos casos, y `npm run reset:aws` borra los usuarios
// registrados y vuelve a poner el contador en 0. La Identidad_Local (tarea 11.1) debe consumir la
// plaza con este mismo `reservadorPlazaDynamo`, no con una lectura seguida de una escritura.
import { UpdateCommand, type DynamoDBDocumentClient } from '@aws-sdk/lib-dynamodb';
import {
  interpretarTopeRegistros,
  MENSAJE_DOMINIO_NO_PERMITIDO,
  MENSAJE_TOPE_REGISTROS,
  universidadDeCorreo,
  validarCorreoAutoRegistro,
} from '@pasate/core';
import { configDynamoDesdeEntorno, crearClienteDocumento, crearClienteDynamo } from '../repositorio/config';
import { clave } from '../repositorio/items';
import { crearLoggerJson, type Logger } from '../log';
import type { EventoPreRegistro } from './tipos';

export interface DependenciasPreRegistro {
  /**
   * Consume atómicamente una plaza del Tope_Registros. Devuelve `true` si la reservó y `false`
   * si el tope ya estaba alcanzado (sin modificar el contador).
   */
  reservarPlazaRegistro: (tope: number) => Promise<boolean>;
  tope: number;
  log: Logger;
}

function nombreError(e: unknown): string {
  return typeof e === 'object' && e !== null && typeof (e as { name?: unknown }).name === 'string'
    ? (e as { name: string }).name
    : '';
}

/**
 * Reserva una plaza con un `UpdateItem` condicional sobre `COUNTER#REGISTROS / TOTAL`. Solo
 * `UpdateItem` (IAM mínimo). Un tope que no es un entero ≥ 1 no admite a nadie y no toca la tabla.
 * Un `valor` no numérico hace fallar la condición: se rechaza (falla cerrado).
 */
export function reservadorPlazaDynamo(doc: DynamoDBDocumentClient, tabla: string): (tope: number) => Promise<boolean> {
  return async (tope) => {
    if (!Number.isSafeInteger(tope) || tope < 1) return false;
    try {
      await doc.send(
        new UpdateCommand({
          TableName: tabla,
          Key: clave.contadorRegistros(),
          UpdateExpression: 'SET valor = if_not_exists(valor, :cero) + :uno, entidad = if_not_exists(entidad, :entidad)',
          ConditionExpression: 'attribute_not_exists(valor) OR valor < :tope',
          ExpressionAttributeValues: { ':cero': 0, ':uno': 1, ':tope': tope, ':entidad': 'CONTADOR' },
        }),
      );
      return true;
    } catch (e) {
      if (nombreError(e) === 'ConditionalCheckFailedException') return false;
      throw e;
    }
  };
}

function rechazar(deps: DependenciasPreRegistro, origen: string, codigo: string, mensaje: string): never {
  deps.log({ nivel: 'info', evento: 'disparador', disparador: 'PRE_REGISTRO', origen, resultado: codigo });
  throw new Error(`${codigo}: ${mensaje}`);
}

export async function procesarPreRegistro(
  evento: EventoPreRegistro,
  deps: DependenciasPreRegistro,
): Promise<EventoPreRegistro> {
  const origen = evento.triggerSource;
  const correo = evento.request.userAttributes.email ?? '';

  if (origen === 'PreSignUp_AdminCreateUser') {
    if (universidadDeCorreo(correo) === null) {
      rechazar(deps, origen, 'DOMINIO_NO_PERMITIDO', MENSAJE_DOMINIO_NO_PERMITIDO);
    }
    deps.log({ nivel: 'info', evento: 'disparador', disparador: 'PRE_REGISTRO', origen, resultado: 'ADMITIDO' });
    return evento;
  }

  if (origen !== 'PreSignUp_SignUp') return evento;

  // El correo se comprueba antes de reservar la plaza: un rechazo propio no gasta plazas.
  const correoValido = validarCorreoAutoRegistro(correo);
  if (!correoValido.ok) rechazar(deps, origen, correoValido.codigo, correoValido.mensaje);

  // Último paso antes de admitir: una vez reservada la plaza, ya no hay rechazos propios.
  if (!(await deps.reservarPlazaRegistro(deps.tope))) {
    rechazar(deps, origen, 'TOPE_REGISTROS', MENSAJE_TOPE_REGISTROS);
  }

  evento.response.autoConfirmUser = true;
  deps.log({ nivel: 'info', evento: 'disparador', disparador: 'PRE_REGISTRO', origen, resultado: 'ADMITIDO' });
  return evento;
}

// Dependencias reales: se crean una vez por contenedor de Lambda, en la primera invocación.
let dependencias: DependenciasPreRegistro | undefined;

function dependenciasDesdeEntorno(): DependenciasPreRegistro {
  if (!dependencias) {
    const config = configDynamoDesdeEntorno();
    const doc = crearClienteDocumento(crearClienteDynamo(config));
    dependencias = {
      reservarPlazaRegistro: reservadorPlazaDynamo(doc, config.tabla),
      tope: interpretarTopeRegistros(process.env.PASATE_TOPE_REGISTROS),
      log: crearLoggerJson(),
    };
  }
  return dependencias;
}

export const handler = (evento: EventoPreRegistro): Promise<EventoPreRegistro> =>
  procesarPreRegistro(evento, dependenciasDesdeEntorno());
