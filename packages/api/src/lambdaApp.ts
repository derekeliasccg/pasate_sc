// Construcción de la app Hono para AWS Lambda, sin efectos al importar: `lambda.ts` la usa con
// DynamoDB y las pruebas con el repositorio en memoria.
//
// Diferencias con el servidor local:
// - Identidad: claims del autorizador JWT de API Gateway (`identidad/apigw.ts`), nunca la
//   Identidad_Local; por eso las rutas `/local/auth/*` no existen en Lambda (Req. 17.6).
// - CORS: lo gestiona API Gateway HTTP API (`corsEnApp: false`), que contesta las solicitudes
//   previas OPTIONS e ignora las cabeceras CORS de la integración. La app sigue rechazando con
//   403 ORIGEN_NO_PERMITIDO los métodos que modifican datos desde un origen ajeno (Req. 1.13).
import type { Hono } from 'hono';
import { createApp } from './app';
import type { Dependencias, Entorno } from './contexto';
import { crearIdentidadApiGateway } from './identidad/apigw';
import type { ConfigDynamo } from './repositorio/config';

export type DependenciasLambda = Omit<Dependencias, 'identidad' | 'rutasIdentidadLocal' | 'corsEnApp'> & {
  /** Id del cliente de aplicación del User Pool: los claims deben traer este `client_id`. */
  clienteId: string;
};

export function crearAppLambda(deps: DependenciasLambda): Hono<Entorno> {
  const { clienteId, ...resto } = deps;
  return createApp({ ...resto, identidad: crearIdentidadApiGateway({ clienteId }), corsEnApp: false });
}

export interface ConfigLambda {
  /** Tabla de AWS, sin endpoint: la Lambda nunca usa DynamoDB Local. */
  dynamo: ConfigDynamo;
  clienteId: string;
  origenWeb: string;
}

function obligatoria(env: NodeJS.ProcessEnv, nombre: string): string {
  const valor = env[nombre]?.trim();
  if (!valor) throw new Error(`Falta la variable de entorno ${nombre}: la Pasate_API en Lambda no puede arrancar sin ella.`);
  return valor;
}

/** Un origen https sin ruta, consulta ni barra final (p. ej. `https://main.abc123.amplifyapp.com`). */
function origenHttps(valor: string): string {
  let url: URL;
  try {
    url = new URL(valor);
  } catch {
    url = new URL('invalido:');
  }
  if (url.protocol !== 'https:' || url.origin !== valor) {
    throw new Error(`PASATE_ORIGEN_WEB debe ser un origen https sin ruta (p. ej. https://main.<appId>.amplifyapp.com); se recibió "${valor}".`);
  }
  return valor;
}

/**
 * Lee la configuración de la Lambda de la API. `PASATE_TABLA`, `PASATE_CLIENTE_ID` y
 * `PASATE_ORIGEN_WEB` son obligatorias: si falta alguna, el arranque falla con un mensaje claro
 * en vez de atender solicitudes mal configuradas. `DYNAMO_ENDPOINT` se ignora.
 */
export function configLambdaDesdeEntorno(env: NodeJS.ProcessEnv = process.env): ConfigLambda {
  const tabla = obligatoria(env, 'PASATE_TABLA');
  const clienteId = obligatoria(env, 'PASATE_CLIENTE_ID');
  const origenWeb = origenHttps(obligatoria(env, 'PASATE_ORIGEN_WEB'));
  return {
    dynamo: { region: env.AWS_REGION?.trim() || 'us-east-1', tabla },
    clienteId,
    origenWeb,
  };
}
