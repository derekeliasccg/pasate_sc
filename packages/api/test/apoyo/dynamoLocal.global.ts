// `globalSetup` de Vitest para los proyectos de integración (`api-integracion` y
// `scripts-integracion`): comprueba una sola vez, antes de cargar los archivos de prueba, que
// DYNAMO_ENDPOINT es local y que DynamoDB Local responde. Si no, la ejecución se aborta con un
// mensaje que indica `npm run local:db` (no se salta nada en silencio: nunca un verde falso).
import { comprobarDynamoLocal, endpointDynamoPruebas } from './dynamoLocal';

export default async function preparar(): Promise<void> {
  await comprobarDynamoLocal(endpointDynamoPruebas());
}
