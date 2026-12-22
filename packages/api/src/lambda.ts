// Handler de AWS Lambda de la Pasate_API (API Gateway HTTP API, payload v2).
// La app se construye una vez por contenedor, al cargar el módulo: si falta configuración,
// la inicialización de la Lambda falla con un mensaje claro.
// No importa la Identidad_Local ni `@hono/node-server` (Req. 17.6); el bundle incluye el mismo
// `@pasate/core` que el Entorno_Local (Req. 16.16).
import { handle } from '@hono/aws-lambda';
import { configLambdaDesdeEntorno, crearAppLambda } from './lambdaApp';
import { crearLoggerJson } from './log';
import { crearRepositorioDynamo } from './repositorio/dynamo';

const config = configLambdaDesdeEntorno(process.env);

const app = crearAppLambda({
  repo: crearRepositorioDynamo(config.dynamo),
  clienteId: config.clienteId,
  reloj: () => new Date(),
  log: crearLoggerJson(),
  origenWeb: config.origenWeb,
});

export const handler = handle(app);
