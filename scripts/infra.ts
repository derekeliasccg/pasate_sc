// Despliegue y eliminación de PasateStack con AWS CDK (Req. 16.1, 16.15).
// Uso: npm run deploy [-- -c presupuestoUsd=5]   (requiere PASATE_ALERT_EMAIL y credenciales de AWS)
//      npm run destroy
// Antes de llamar a CDK confirma la cuenta con STS y la muestra (solo el id). `deploy` pasa
// `-c alertEmail=$PASATE_ALERT_EMAIL` y `--outputs-file cdk-outputs.json`, que escribe
// `infra/cdk-outputs.json` (ignorado por git), la fuente de salidas de los demás scripts de AWS.
// CDK pide confirmación de los cambios de IAM al desplegar y de la eliminación al destruir.
import { join } from 'node:path';
import { STSClient } from '@aws-sdk/client-sts';
import { cuentaActual, REGION_PASATE } from './lib/aws';
import { ejecutar } from './lib/cli';
import { ejecutarNpm } from './lib/proceso';
import { RAIZ_REPO } from './lib/salidas';

const CORREO = /^[A-Za-z0-9._+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}$/;
const EXTRA = /^[A-Za-z0-9=._:/@+-]+$/;

/** Correo de las alarmas y del presupuesto desde `PASATE_ALERT_EMAIL`. */
export function leerCorreoAlertas(env: NodeJS.ProcessEnv = process.env): string {
  const correo = env.PASATE_ALERT_EMAIL?.trim();
  if (!correo) {
    throw new Error('Falta PASATE_ALERT_EMAIL con el correo de las alarmas y del presupuesto. Defínelo en el entorno o en el .env raíz.');
  }
  if (!CORREO.test(correo)) throw new Error('PASATE_ALERT_EMAIL no tiene formato de correo.');
  return correo;
}

/** Argumentos de npm para `deploy` o `destroy` del workspace de infra. */
export function argumentosCdk(accion: 'deploy' | 'destroy', extra: readonly string[], env: NodeJS.ProcessEnv = process.env): string[] {
  const invalido = extra.find((a) => !EXTRA.test(a));
  if (invalido !== undefined) throw new Error('Argumento adicional no permitido para CDK.');
  const base = ['run', accion, '-w', '@pasate/infra', '--'];
  if (accion === 'destroy') return [...base, ...extra];
  return [...base, '--outputs-file', 'cdk-outputs.json', '-c', `alertEmail=${leerCorreoAlertas(env)}`, ...extra];
}

const esPrincipal = process.argv[1] !== undefined && /infra\.ts$/.test(process.argv[1]);
if (esPrincipal) {
  ejecutar(async () => {
    const [accion, ...extra] = process.argv.slice(2);
    if (accion !== 'deploy' && accion !== 'destroy') throw new Error('Uso: tsx scripts/infra.ts deploy|destroy [argumentos de CDK].');
    const args = argumentosCdk(accion, extra);
    const sts = new STSClient({ region: REGION_PASATE });
    try {
      console.log(`Cuenta de AWS ${await cuentaActual(sts)}, región ${REGION_PASATE}.`);
    } finally {
      sts.destroy();
    }
    await ejecutarNpm(args, RAIZ_REPO);
    if (accion === 'deploy') console.log(`Salidas de la pila en ${join(RAIZ_REPO, 'infra', 'cdk-outputs.json')}.`);
  });
}
