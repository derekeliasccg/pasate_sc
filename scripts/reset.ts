// Restablece los datos demo al estado inicial (Req. 4.11).
// Uso: npm run reset:local        (requiere `npm run local:db` y PASATE_DEMO_PASSWORD)
//      npm run reset:aws [-- --si] (requiere `npm run deploy`, credenciales de AWS y PASATE_DEMO_PASSWORD)
// Local: borra todo lo que hay en la tabla local y vuelve a cargar el seed con fechas nuevas.
// AWS: muestra la cuenta, la tabla y el User Pool y pide confirmación (salvo `--si`); comprueba la
// procedencia de las Cuentas_Demo antes de borrar nada (ver `lib/seed-aws.ts`), borra de Cognito
// los usuarios que no son Cuentas_Demo, borra de la tabla lo que no es del seed y vuelve a sembrar.
import { CognitoIdentityProviderClient } from '@aws-sdk/client-cognito-identity-provider';
import { crearClienteDocumento, crearClienteDynamo } from '@pasate/api/config';
import { confirmar, prepararAws, tieneOpcionSi } from './lib/aws';
import { ejecutar, leerContrasenaDemo, leerDestino } from './lib/cli';
import { abrirTablaLocal } from './lib/local';
import { restablecerAws } from './lib/seed-aws';
import { restablecer } from './lib/seed-local';

async function resetLocal(contrasena: string): Promise<void> {
  const { endpoint, tabla, doc, cerrar } = await abrirTablaLocal();
  try {
    const r = await restablecer(doc, tabla, { ahora: new Date(), contrasena });
    console.log(
      `Datos demo restablecidos en ${tabla} (${endpoint}): ${r.borrados} ítems borrados; ` +
        `${r.clubes} clubes, ${r.cuentas} cuentas, ${r.eventos} eventos y ${r.reservas} reservas demo cargados.`,
    );
  } finally {
    cerrar();
  }
}

async function resetAws(argv: readonly string[], contrasena: string): Promise<void> {
  const { salidas, cuenta } = await prepararAws({ argv });
  console.log(
    `Se borrarán los usuarios no demo del User Pool ${salidas.userPoolId} y todos los ítems de la tabla ` +
      `${salidas.tableName} (cuenta ${cuenta}), y se volverá a cargar el seed.`,
  );
  if (!tieneOpcionSi(argv) && !(await confirmar('¿Restablecer los datos demo en AWS?'))) {
    console.log('Cancelado: no se modificó nada.');
    return;
  }
  const cognito = new CognitoIdentityProviderClient({ region: salidas.region });
  const dynamo = crearClienteDynamo({ region: salidas.region, tabla: salidas.tableName });
  try {
    const r = await restablecerAws(
      { cognito, doc: crearClienteDocumento(dynamo), userPoolId: salidas.userPoolId, tabla: salidas.tableName, log: console.log },
      { ahora: new Date(), contrasena },
    );
    console.log(
      `Datos demo restablecidos en AWS: ${r.usuariosBorrados} usuarios y ${r.borrados} ítems borrados; ` +
        `${r.clubes} clubes, ${r.cuentas} cuentas, ${r.eventos} eventos y ${r.reservas} reservas demo cargados.`,
    );
  } finally {
    cognito.destroy();
    dynamo.destroy();
  }
}

ejecutar(async () => {
  const argv = process.argv.slice(2);
  const destino = leerDestino(argv);
  const contrasena = leerContrasenaDemo();
  if (destino === 'aws') await resetAws(argv, contrasena);
  else await resetLocal(contrasena);
});
