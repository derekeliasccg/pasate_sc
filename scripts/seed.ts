// Carga el Demo_Seed (Req. 4.1–4.10).
// Uso: npm run seed:local   (requiere `npm run local:db` y PASATE_DEMO_PASSWORD)
//      npm run seed:aws     (requiere `npm run deploy`, credenciales de AWS y PASATE_DEMO_PASSWORD)
// Idempotente: reescribe los ítems del seed y no borra nada. Si la tabla tiene datos creados
// después del seed, se detiene y pide usar `npm run reset:local` o `npm run reset:aws`.
import { CognitoIdentityProviderClient } from '@aws-sdk/client-cognito-identity-provider';
import { crearClienteDocumento, crearClienteDynamo } from '@pasate/api/config';
import { prepararAws } from './lib/aws';
import { ejecutar, leerContrasenaDemo, leerDestino } from './lib/cli';
import { abrirTablaLocal } from './lib/local';
import { sembrarAws } from './lib/seed-aws';
import { sembrar } from './lib/seed-local';

async function seedLocal(contrasena: string): Promise<void> {
  const { endpoint, tabla, doc, cerrar } = await abrirTablaLocal();
  try {
    const r = await sembrar(doc, tabla, { ahora: new Date(), contrasena });
    console.log(
      `Seed cargado en ${tabla} (${endpoint}): ${r.clubes} clubes, ${r.cuentas} cuentas, ` +
        `${r.eventos} eventos y ${r.reservas} reservas demo.`,
    );
  } finally {
    cerrar();
  }
}

async function seedAws(argv: readonly string[], contrasena: string): Promise<void> {
  const { salidas } = await prepararAws({ argv });
  console.log(`Seed en la tabla ${salidas.tableName} y el User Pool ${salidas.userPoolId}.`);
  const cognito = new CognitoIdentityProviderClient({ region: salidas.region });
  const dynamo = crearClienteDynamo({ region: salidas.region, tabla: salidas.tableName });
  try {
    const r = await sembrarAws(
      { cognito, doc: crearClienteDocumento(dynamo), userPoolId: salidas.userPoolId, tabla: salidas.tableName, log: console.log },
      { ahora: new Date(), contrasena },
    );
    console.log(`Seed cargado en AWS: ${r.clubes} clubes, ${r.cuentas} cuentas, ${r.eventos} eventos y ${r.reservas} reservas demo.`);
  } finally {
    cognito.destroy();
    dynamo.destroy();
  }
}

ejecutar(async () => {
  const argv = process.argv.slice(2);
  const destino = leerDestino(argv);
  const contrasena = leerContrasenaDemo();
  if (destino === 'aws') await seedAws(argv, contrasena);
  else await seedLocal(contrasena);
});
