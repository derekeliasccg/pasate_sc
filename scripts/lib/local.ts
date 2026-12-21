// Conexión a DynamoDB Local para los scripts. Solo acepta endpoints de localhost:
// ningún script de esta carpeta puede escribir en AWS por accidente.
import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import type { DynamoDBDocumentClient } from '@aws-sdk/lib-dynamodb';
import { crearClienteDocumento } from '@pasate/api/config';
import { crearTablaSiNoExiste } from '@pasate/api/tabla';

const HOSTS_LOCALES = new Set(['localhost', '127.0.0.1', '[::1]']);

/** Endpoint de `DYNAMO_ENDPOINT` (por defecto `http://localhost:8000`). Lanza si no es local. */
export function endpointLocal(env: NodeJS.ProcessEnv = process.env): string {
  const endpoint = env.DYNAMO_ENDPOINT?.trim() || 'http://localhost:8000';
  let url: URL;
  try {
    url = new URL(endpoint);
  } catch {
    throw new Error(`DYNAMO_ENDPOINT no es una URL válida: ${endpoint}`);
  }
  if (!HOSTS_LOCALES.has(url.hostname)) {
    throw new Error(`Este script solo actúa sobre DynamoDB Local; DYNAMO_ENDPOINT apunta a ${url.hostname}.`);
  }
  return endpoint;
}

export function tablaLocal(env: NodeJS.ProcessEnv = process.env): string {
  return env.PASATE_TABLA?.trim() || 'Pasate';
}

export function crearClienteLocal(endpoint: string): DynamoDBClient {
  return new DynamoDBClient({
    region: 'us-east-1',
    endpoint,
    // DynamoDB Local acepta cualquier credencial; estas son ficticias.
    credentials: { accessKeyId: 'local', secretAccessKey: 'local' },
  });
}

export interface TablaLocal {
  endpoint: string;
  tabla: string;
  doc: DynamoDBDocumentClient;
  cerrar: () => void;
}

/**
 * Conecta con DynamoDB Local y crea la tabla si falta. Si DynamoDB Local no responde,
 * lanza un error con la pista de `npm run local:db`.
 */
export async function abrirTablaLocal(env: NodeJS.ProcessEnv = process.env): Promise<TablaLocal> {
  const endpoint = endpointLocal(env);
  const tabla = tablaLocal(env);
  const cliente = crearClienteLocal(endpoint);
  try {
    await crearTablaSiNoExiste(cliente, tabla);
  } catch (e) {
    cliente.destroy();
    throw errorDeConexion(e, endpoint, 'preparar la tabla');
  }
  return { endpoint, tabla, doc: crearClienteDocumento(cliente), cerrar: () => cliente.destroy() };
}

/** Mensaje de error de conexión con la pista para arrancar DynamoDB Local. */
export function errorDeConexion(e: unknown, endpoint: string, accion: string): Error {
  const detalle = e instanceof Error ? e.message || (e as NodeJS.ErrnoException).code || e.name : String(e);
  return new Error(`No se pudo ${accion} en ${endpoint} (${detalle}). ¿Arrancaste DynamoDB Local con \`npm run local:db\`?`);
}
