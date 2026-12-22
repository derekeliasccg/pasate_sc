// Publica la Pasate_Web en Amplify Hosting (Req. 16.2).
// Uso: npm run deploy:web   (requiere `npm run deploy` y credenciales de AWS)
// Pasos: salidas de la pila (`infra/cdk-outputs.json`) → `packages/web/.env.production.local`
// (generar-env-web) → `npm run build -w @pasate/web` → zip de `packages/web/dist` → comprobación
// del meta CSP de `index.html` → CreateDeployment → PUT del zip → StartDeployment → GetJob hasta SUCCEED/FAILED → WebUrl.
import { join } from 'node:path';
import { AmplifyClient } from '@aws-sdk/client-amplify';
import { DESTINO_POR_DEFECTO, generarEnvWeb } from './generar-env-web';
import { prepararAws } from './lib/aws';
import { ejecutar } from './lib/cli';
import { ejecutarNpm } from './lib/proceso';
import { RAIZ_REPO, RUTA_SALIDAS } from './lib/salidas';
import { comprimirDirectorio, entornoBuildWeb, publicarEnAmplify, verificarPoliticaConexion } from './lib/web-aws';

const DIST = join(RAIZ_REPO, 'packages', 'web', 'dist');

ejecutar(async () => {
  const { salidas } = await prepararAws({ argv: process.argv.slice(2) });
  const { destino, variables } = await generarEnvWeb(RUTA_SALIDAS, DESTINO_POR_DEFECTO);
  console.log(`Variables de la web escritas en ${destino}.`);

  // Sin las VITE_* del `.env` raíz (modo local), que Vite antepondría al .env.production.local.
  await ejecutarNpm(['run', 'build', '-w', '@pasate/web'], RAIZ_REPO, entornoBuildWeb(process.env, variables));
  const zip = await comprimirDirectorio(DIST);
  // La cabecera CSP de Amplify admite cualquier execute-api de la región; el meta del build la
  // restringe a esta API. Sin ese meta no se publica.
  verificarPoliticaConexion(zip, { apiUrl: variables.VITE_API_URL, region: variables.VITE_COGNITO_REGION });

  const amplify = new AmplifyClient({ region: salidas.region });
  try {
    await publicarEnAmplify(
      { amplify, fetch: (url, init) => fetch(url, init), log: console.log },
      { appId: salidas.amplifyAppId, rama: salidas.amplifyBranch },
      zip,
    );
  } finally {
    amplify.destroy();
  }
  console.log(`Web publicada en ${salidas.webUrl}`);
});
