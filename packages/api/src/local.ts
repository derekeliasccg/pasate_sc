// Servidor Node del Entorno_Local: la misma app Hono con DynamoDB Local y la Identidad_Local.
// Uso: npm run dev (o npm run api:local). Requiere `npm run local:db` y `npm run seed:local`.
// La configuración se lee de las variables de entorno (Req. 17.4); el script npm carga el
// `.env` de la raíz si existe.
import { serve } from '@hono/node-server';
import { createApp } from './app';
import { crearIdentidadLocal } from './identidad/local';
import { crearLoggerJson } from './log';
import { configDynamoDesdeEntorno } from './repositorio/config';
import { crearRepositorioDynamo } from './repositorio/dynamo';

const HOSTS_LOCALES = new Set(['localhost', '127.0.0.1', '[::1]']);

/** El servidor local solo habla con DynamoDB Local, nunca con una tabla de AWS. */
function endpointDynamoLocal(env: NodeJS.ProcessEnv): string {
  const endpoint = env.DYNAMO_ENDPOINT?.trim() || 'http://localhost:8000';
  let host: string;
  try {
    host = new URL(endpoint).hostname;
  } catch {
    throw new Error(`DYNAMO_ENDPOINT no es una URL válida: ${endpoint}`);
  }
  if (!HOSTS_LOCALES.has(host)) {
    throw new Error(`El servidor local solo usa DynamoDB Local; DYNAMO_ENDPOINT apunta a ${host}.`);
  }
  return endpoint;
}

function arrancar(): void {
  const env = process.env;
  const reloj = () => new Date();
  const config = { ...configDynamoDesdeEntorno(env), endpoint: endpointDynamoLocal(env) };
  const repo = crearRepositorioDynamo(config);
  // La guardia de la Identidad_Local se aplica aquí: lanza fuera del Entorno_Local (Req. 17.6).
  const identidad = crearIdentidadLocal({ credenciales: repo, reloj, env });
  const origenWeb = env.PASATE_ORIGEN_WEB?.trim() || 'http://localhost:5173';
  const puerto = Number(env.PASATE_PUERTO_API) || 3001;

  const app = createApp({
    repo,
    identidad: identidad.resolver,
    rutasIdentidadLocal: identidad.rutas,
    reloj,
    log: crearLoggerJson(),
    origenWeb,
  });

  serve({ fetch: app.fetch, port: puerto, hostname: '127.0.0.1' }, (info) => {
    console.log(`Pasate_API local en http://127.0.0.1:${info.port} (tabla ${config.tabla} en ${config.endpoint}; CORS ${origenWeb})`);
  });
}

try {
  arrancar();
} catch (e) {
  console.error(`No se pudo arrancar la Pasate_API local: ${e instanceof Error ? e.message : String(e)}`);
  process.exit(1);
}
