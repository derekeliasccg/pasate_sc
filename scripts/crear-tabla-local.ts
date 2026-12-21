// Crea la tabla única `Pasate` (PK/SK, GSI1, GSI2) en DynamoDB Local. Idempotente.
// Uso: npm run local:tabla   (requiere `npm run local:db`)
// Solo actúa sobre un endpoint local: nunca crea recursos en AWS.
import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { crearTablaSiNoExiste } from '@pasate/api/tabla';

const HOSTS_LOCALES = new Set(['localhost', '127.0.0.1', '[::1]']);

function endpointLocal(env: NodeJS.ProcessEnv = process.env): string {
  const endpoint = env.DYNAMO_ENDPOINT?.trim() || 'http://localhost:8000';
  let url: URL;
  try {
    url = new URL(endpoint);
  } catch {
    throw new Error(`DYNAMO_ENDPOINT no es una URL válida: ${endpoint}`);
  }
  if (!HOSTS_LOCALES.has(url.hostname)) {
    throw new Error(`Este script solo crea la tabla en DynamoDB Local; DYNAMO_ENDPOINT apunta a ${url.hostname}.`);
  }
  return endpoint;
}

async function main(): Promise<void> {
  const endpoint = endpointLocal();
  const tabla = process.env.PASATE_TABLA?.trim() || 'Pasate';
  const cliente = new DynamoDBClient({
    region: 'us-east-1',
    endpoint,
    // DynamoDB Local acepta cualquier credencial; estas son ficticias.
    credentials: { accessKeyId: 'local', secretAccessKey: 'local' },
  });
  try {
    const resultado = await crearTablaSiNoExiste(cliente, tabla);
    console.log(resultado === 'CREADA' ? `Tabla ${tabla} creada en ${endpoint}.` : `La tabla ${tabla} ya existe en ${endpoint}.`);
  } catch (e) {
    const detalle = e instanceof Error ? e.message || (e as NodeJS.ErrnoException).code || e.name : String(e);
    throw new Error(`No se pudo crear la tabla en ${endpoint} (${detalle}). ¿Arrancaste DynamoDB Local con \`npm run local:db\`?`);
  } finally {
    cliente.destroy();
  }
}

main().catch((e: unknown) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
