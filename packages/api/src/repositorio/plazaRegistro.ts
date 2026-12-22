// Reserva atómica de una plaza del Tope_Registros (Req. 2.13). La comparten el
// Disparador_Preregistro (AWS) y la Identidad_Local (`POST /local/auth/registro`), para que las dos
// consuman la plaza con la misma escritura condicional y nunca superen el tope (Req. 17.3).
//
//   SET valor = if_not_exists(valor, 0) + 1   si   attribute_not_exists(valor) OR valor < tope
//
// DynamoDB serializa las escrituras sobre un mismo ítem, así que dos altas simultáneas con una sola
// plaza libre terminan con una admitida y la otra rechazada.
import { UpdateCommand, type DynamoDBDocumentClient } from '@aws-sdk/lib-dynamodb';
import { clave } from './items';

function nombreError(e: unknown): string {
  return typeof e === 'object' && e !== null && typeof (e as { name?: unknown }).name === 'string'
    ? (e as { name: string }).name
    : '';
}

/**
 * Reserva una plaza con un `UpdateItem` condicional sobre `COUNTER#REGISTROS / TOTAL`. Solo
 * `UpdateItem` (IAM mínimo del disparador). Devuelve `true` si la reservó y `false` si el tope ya
 * estaba alcanzado, sin modificar el contador. Un tope que no es un entero ≥ 1 no admite a nadie y
 * no toca la tabla. Un `valor` no numérico hace fallar la condición: se rechaza (falla cerrado).
 */
export function reservadorPlazaDynamo(
  doc: Pick<DynamoDBDocumentClient, 'send'>,
  tabla: string,
): (tope: number) => Promise<boolean> {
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
