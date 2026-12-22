// Prueba_Humo contra AWS (Req. 21.1, 21.4–21.6). Pasos y medición en `lib/humo.ts`.
// Uso: npm run smoke   (requiere `npm run deploy`, `npm run seed:aws`, credenciales de AWS y
// PASATE_DEMO_PASSWORD). Termina con código 1 e indica el paso que falló. Al final siempre
// restablece los datos demo en AWS, sin pedir confirmación.
import { CognitoIdentityProviderClient } from '@aws-sdk/client-cognito-identity-provider';
import { crearClienteDocumento, crearClienteDynamo } from '@pasate/api/config';
import { prepararAws } from './lib/aws';
import { ejecutar, leerContrasenaDemo } from './lib/cli';
import { codigoSalida, ejecutarHumo } from './lib/humo';
import { restablecerAws } from './lib/seed-aws';
import { iniciarSesionSrp } from './lib/srp';

ejecutar(async () => {
  const contrasena = leerContrasenaDemo();
  const { salidas } = await prepararAws({ argv: process.argv.slice(2) });
  const cognito = new CognitoIdentityProviderClient({ region: salidas.region });
  const dynamo = crearClienteDynamo({ region: salidas.region, tabla: salidas.tableName });
  const doc = crearClienteDocumento(dynamo);
  try {
    const r = await ejecutarHumo({
      salidas,
      contrasena,
      iniciarSesion: (correo, clave) =>
        iniciarSesionSrp(cognito, { userPoolId: salidas.userPoolId, clientId: salidas.userPoolClientId, correo, contrasena: clave }),
      fetch: (url, init) => fetch(url, init),
      restablecer: async () => {
        const reset = await restablecerAws(
          { cognito, doc, userPoolId: salidas.userPoolId, tabla: salidas.tableName },
          { ahora: new Date(), contrasena },
        );
        console.log(`       ${reset.usuariosBorrados} usuarios y ${reset.borrados} ítems borrados; seed cargado de nuevo.`);
      },
    });
    if (r.ok) {
      console.log(`Prueba_Humo superada. p95 de creación de Reserva: ${Math.round(r.p95Ms ?? 0)} ms.`);
    } else {
      console.error(`Prueba_Humo fallida en el paso «${r.pasoFallido}».`);
    }
    process.exitCode = codigoSalida(r);
  } finally {
    cognito.destroy();
    dynamo.destroy();
  }
});
