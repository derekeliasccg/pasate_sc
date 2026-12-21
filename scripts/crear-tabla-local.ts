// Crea la tabla única `Pasate` (PK/SK, GSI1, GSI2) en DynamoDB Local. Idempotente.
// Uso: npm run local:tabla   (requiere `npm run local:db`)
// Solo actúa sobre un endpoint local: nunca crea recursos en AWS.
import { crearTablaSiNoExiste } from '@pasate/api/tabla';
import { crearClienteLocal, endpointLocal, errorDeConexion, tablaLocal } from './lib/local';

async function main(): Promise<void> {
  const endpoint = endpointLocal();
  const tabla = tablaLocal();
  const cliente = crearClienteLocal(endpoint);
  try {
    const resultado = await crearTablaSiNoExiste(cliente, tabla);
    console.log(resultado === 'CREADA' ? `Tabla ${tabla} creada en ${endpoint}.` : `La tabla ${tabla} ya existe en ${endpoint}.`);
  } catch (e) {
    throw errorDeConexion(e, endpoint, 'crear la tabla');
  } finally {
    cliente.destroy();
  }
}

main().catch((e: unknown) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
