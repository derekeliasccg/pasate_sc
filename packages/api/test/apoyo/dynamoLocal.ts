// DynamoDB Local para las pruebas de integración (Req. 18.1): solo se aceptan endpoints de
// localhost, con credenciales ficticias, para que `npm test` nunca hable con AWS.
import { DynamoDBClient, ListTablesCommand } from '@aws-sdk/client-dynamodb';

const HOSTS_LOCALES = new Set(['localhost', '127.0.0.1', '[::1]']);

/** Endpoint de `DYNAMO_ENDPOINT` (por defecto `http://localhost:8000`). Lanza si no es local. */
export function endpointDynamoPruebas(env: NodeJS.ProcessEnv = process.env): string {
  const endpoint = env.DYNAMO_ENDPOINT?.trim() || 'http://localhost:8000';
  let host: string;
  try {
    host = new URL(endpoint).hostname;
  } catch {
    throw new Error(`DYNAMO_ENDPOINT no es una URL válida: ${endpoint}`);
  }
  if (!HOSTS_LOCALES.has(host)) {
    throw new Error(`Las pruebas solo usan DynamoDB Local; DYNAMO_ENDPOINT apunta a ${host}.`);
  }
  return endpoint;
}

/** Mensaje que ve quien ejecuta `npm test` sin DynamoDB Local. */
export function mensajeSinDynamoLocal(endpoint: string, detalle: string): string {
  return `DynamoDB Local no responde en ${endpoint} (${detalle}). Arráncalo con \`npm run local:db\` y vuelve a ejecutar \`npm test\`.`;
}

/** Comprueba que DynamoDB Local responde; si no, lanza con la pista de `npm run local:db`. */
export async function comprobarDynamoLocal(endpoint: string): Promise<void> {
  const cliente = new DynamoDBClient({
    region: 'us-east-1',
    endpoint,
    // DynamoDB Local acepta cualquier credencial; estas son ficticias.
    credentials: { accessKeyId: 'local', secretAccessKey: 'local' },
    maxAttempts: 1,
    requestHandler: { connectionTimeout: 2_000, requestTimeout: 5_000 },
  });
  try {
    await cliente.send(new ListTablesCommand({ Limit: 1 }));
  } catch (e) {
    const detalle = e instanceof Error ? e.message || (e as NodeJS.ErrnoException).code || e.name : String(e);
    throw new Error(mensajeSinDynamoLocal(endpoint, detalle));
  } finally {
    cliente.destroy();
  }
}
