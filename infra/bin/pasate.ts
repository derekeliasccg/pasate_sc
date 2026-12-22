// App de CDK de Pásate. Contexto: `entorno` (demo), `alertEmail` (obligatorio al desplegar con
// `npm run deploy`, que pasa `exigirAlertEmail=true`) y `presupuestoUsd` (5).
// Región fija us-east-1; la cuenta solo se fija si la CLI la conoce, así `cdk synth` no la busca.
import { App } from 'aws-cdk-lib';
import { leerConfiguracion } from '../lib/configuracion';
import { aplicarEtiquetas } from '../lib/etiquetas';
import { PasateStack } from '../lib/pasate-stack';

const app = new App();
const config = leerConfiguracion(app.node);

if (config.alertEmailEsMarcador) {
  // Por stderr y no como anotación de CDK, para que `cdk synth --strict` no falle.
  console.warn(
    `[pasate] Sin contexto "alertEmail": las alarmas y el presupuesto usan el marcador ${config.alertEmail}. ` +
      'Para desplegar: npm run deploy -w @pasate/infra -- -c alertEmail=<correo>.',
  );
}

const cuenta = process.env.CDK_DEFAULT_ACCOUNT;
new PasateStack(app, 'PasateStack', {
  env: { region: 'us-east-1', ...(cuenta ? { account: cuenta } : {}) },
  entorno: config.entorno,
  alertEmail: config.alertEmail,
  presupuestoUsd: config.presupuestoUsd,
});

aplicarEtiquetas(app, config.entorno);
