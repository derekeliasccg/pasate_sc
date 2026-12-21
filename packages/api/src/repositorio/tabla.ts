import {
  CreateTableCommand,
  DeleteTableCommand,
  DescribeTableCommand,
  waitUntilTableExists,
  type CreateTableCommandInput,
  type DynamoDBClient,
} from '@aws-sdk/client-dynamodb';

export const INDICE_GSI1 = 'GSI1';
export const INDICE_GSI2 = 'GSI2';

/** Tabla única `Pasate`: `PK`/`SK` más GSI1 y GSI2, todo string y bajo demanda. */
export function definicionTabla(nombre: string): CreateTableCommandInput {
  const indice = (nombreIndice: string, pk: string, sk: string) => ({
    IndexName: nombreIndice,
    KeySchema: [
      { AttributeName: pk, KeyType: 'HASH' as const },
      { AttributeName: sk, KeyType: 'RANGE' as const },
    ],
    Projection: { ProjectionType: 'ALL' as const },
  });
  return {
    TableName: nombre,
    BillingMode: 'PAY_PER_REQUEST',
    AttributeDefinitions: ['PK', 'SK', 'GSI1PK', 'GSI1SK', 'GSI2PK', 'GSI2SK'].map((a) => ({
      AttributeName: a,
      AttributeType: 'S' as const,
    })),
    KeySchema: [
      { AttributeName: 'PK', KeyType: 'HASH' },
      { AttributeName: 'SK', KeyType: 'RANGE' },
    ],
    GlobalSecondaryIndexes: [
      indice(INDICE_GSI1, 'GSI1PK', 'GSI1SK'),
      indice(INDICE_GSI2, 'GSI2PK', 'GSI2SK'),
    ],
  };
}

function esError(e: unknown, nombre: string): boolean {
  return e instanceof Error && e.name === nombre;
}

/** Crea la tabla si no existe. Idempotente: si ya existe, no falla. */
export async function crearTablaSiNoExiste(
  cliente: DynamoDBClient,
  nombre: string,
): Promise<'CREADA' | 'EXISTENTE'> {
  try {
    await cliente.send(new DescribeTableCommand({ TableName: nombre }));
    return 'EXISTENTE';
  } catch (e) {
    if (!esError(e, 'ResourceNotFoundException')) throw e;
  }
  try {
    await cliente.send(new CreateTableCommand(definicionTabla(nombre)));
  } catch (e) {
    if (esError(e, 'ResourceInUseException')) return 'EXISTENTE';
    throw e;
  }
  await waitUntilTableExists({ client: cliente, maxWaitTime: 30 }, { TableName: nombre });
  return 'CREADA';
}

/** Borra la tabla si existe. Pensado para pruebas contra DynamoDB Local. */
export async function borrarTabla(cliente: DynamoDBClient, nombre: string): Promise<void> {
  try {
    await cliente.send(new DeleteTableCommand({ TableName: nombre }));
  } catch (e) {
    if (!esError(e, 'ResourceNotFoundException')) throw e;
  }
}
