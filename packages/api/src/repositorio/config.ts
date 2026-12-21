import { DynamoDBClient, type DynamoDBClientConfig } from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient } from '@aws-sdk/lib-dynamodb';

export interface ConfigDynamo {
  region: string;
  tabla: string;
  /** Solo en el Entorno_Local (DynamoDB Local). Vacío en AWS. */
  endpoint?: string;
}

/** Lee la configuración de DynamoDB de las variables de entorno (Req. 17.4). */
export function configDynamoDesdeEntorno(env: NodeJS.ProcessEnv = process.env): ConfigDynamo {
  const endpoint = env.DYNAMO_ENDPOINT?.trim();
  return {
    region: env.AWS_REGION?.trim() || 'us-east-1',
    tabla: env.PASATE_TABLA?.trim() || 'Pasate',
    ...(endpoint ? { endpoint } : {}),
  };
}

/**
 * Crea el cliente de bajo nivel. Con `endpoint` (DynamoDB Local) usa credenciales ficticias,
 * que DynamoDB Local acepta sin validar; sin `endpoint` usa la cadena de credenciales de AWS.
 */
export function crearClienteDynamo(config: ConfigDynamo, extra: DynamoDBClientConfig = {}): DynamoDBClient {
  return new DynamoDBClient({
    region: config.region,
    ...(config.endpoint
      ? { endpoint: config.endpoint, credentials: { accessKeyId: 'local', secretAccessKey: 'local' } }
      : {}),
    ...extra,
  });
}

export function crearClienteDocumento(cliente: DynamoDBClient): DynamoDBDocumentClient {
  return DynamoDBDocumentClient.from(cliente, {
    marshallOptions: { removeUndefinedValues: true },
  });
}
