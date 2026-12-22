// Disparador_Preregistro de Cognito (Req. 2.2, 2.4, 2.13).
// - `PreSignUp_SignUp`: valida el dominio y el Tope_Registros con `validarAutoRegistro` del core y,
//   si pasa, confirma la Cuenta sin verificar el correo (`autoConfirmUser`, nunca `autoVerifyEmail`).
// - `PreSignUp_AdminCreateUser` (seed): solo valida el dominio; no autoconfirma.
// - Otros orígenes: devuelve el evento sin cambios.
// Para rechazar, lanza `Error('<CODIGO>: <mensaje>')`; Cognito lo entrega a la web como
// `UserLambdaValidationException` con ese texto.
import { GetCommand, type DynamoDBDocumentClient } from '@aws-sdk/lib-dynamodb';
import {
  interpretarTopeRegistros,
  MENSAJE_DOMINIO_NO_PERMITIDO,
  universidadDeCorreo,
  validarAutoRegistro,
} from '@pasate/core';
import { configDynamoDesdeEntorno, crearClienteDocumento, crearClienteDynamo } from '../repositorio/config';
import { clave } from '../repositorio/items';
import { crearLoggerJson, type Logger } from '../log';
import type { EventoPreRegistro } from './tipos';

export interface DependenciasPreRegistro {
  /** Cuentas creadas por registro hasta ahora (0 si el contador no existe). */
  leerContadorRegistros: () => Promise<number>;
  tope: number;
  log: Logger;
}

/** Lee `COUNTER#REGISTROS / TOTAL` con lectura consistente. Solo `GetItem` (IAM mínimo). */
export function lectorContadorDynamo(doc: DynamoDBDocumentClient, tabla: string): () => Promise<number> {
  return async () => {
    const r = await doc.send(new GetCommand({ TableName: tabla, Key: clave.contadorRegistros(), ConsistentRead: true }));
    const valor = Number(r.Item?.valor ?? 0);
    return Number.isFinite(valor) ? valor : 0;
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

  // El dominio se comprueba antes de leer el contador: un dominio rechazado no toca la tabla.
  if (universidadDeCorreo(correo) === null) {
    rechazar(deps, origen, 'DOMINIO_NO_PERMITIDO', MENSAJE_DOMINIO_NO_PERMITIDO);
  }
  const resultado = validarAutoRegistro(correo, await deps.leerContadorRegistros(), deps.tope);
  if (!resultado.ok) rechazar(deps, origen, resultado.codigo, resultado.mensaje);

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
      leerContadorRegistros: lectorContadorDynamo(doc, config.tabla),
      tope: interpretarTopeRegistros(process.env.PASATE_TOPE_REGISTROS),
      log: crearLoggerJson(),
    };
  }
  return dependencias;
}

export const handler = (evento: EventoPreRegistro): Promise<EventoPreRegistro> =>
  procesarPreRegistro(evento, dependenciasDesdeEntorno());
