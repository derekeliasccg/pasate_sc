import { describe, expect, it } from 'vitest';
import { comprobarDynamoLocal, endpointDynamoPruebas } from './dynamoLocal';

describe('DynamoDB Local de las pruebas', () => {
  it('R18.1 solo acepta endpoints de localhost', () => {
    expect(endpointDynamoPruebas({})).toBe('http://localhost:8000');
    expect(endpointDynamoPruebas({ DYNAMO_ENDPOINT: 'http://127.0.0.1:8000' })).toBe('http://127.0.0.1:8000');
    expect(() => endpointDynamoPruebas({ DYNAMO_ENDPOINT: 'https://dynamodb.us-east-1.amazonaws.com' })).toThrow(/solo usan DynamoDB Local/);
    expect(() => endpointDynamoPruebas({ DYNAMO_ENDPOINT: 'no es url' })).toThrow(/no es una URL válida/);
  });

  it('R18.1 si DynamoDB Local no responde, el error indica `npm run local:db`', async () => {
    // El puerto 1 de localhost no tiene servicio: la conexión se rechaza sin salir de la máquina.
    await expect(comprobarDynamoLocal('http://127.0.0.1:1')).rejects.toThrow(/DynamoDB Local no responde en http:\/\/127\.0\.0\.1:1 .*`npm run local:db`/);
  });
});
