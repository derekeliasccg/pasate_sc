// Salidas de PasateStack para los scripts de AWS (seed, reset, deploy-web y smoke).
//
// Fuente única: `infra/cdk-outputs.json`, que escribe `npm run deploy`
// (`cdk deploy --outputs-file cdk-outputs.json`, ignorado por git). Ningún script de AWS tiene
// ids, URLs ni nombres de recursos escritos en el código: todos salen de este archivo.
// Reutiliza la validación de `generar-env-web.ts` (ApiUrl, UserPoolId, UserPoolClientId, Region).
import { readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { extraerSalidas, NOMBRE_PILA, variablesDesdeSalidas } from '../generar-env-web';

export const RAIZ_REPO = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
/** Ruta por defecto del archivo de salidas (relativa a `infra/`, donde corre `cdk deploy`). */
export const RUTA_SALIDAS = join(RAIZ_REPO, 'infra', 'cdk-outputs.json');

export interface SalidasPasate {
  apiUrl: string;
  userPoolId: string;
  userPoolClientId: string;
  region: string;
  amplifyAppId: string;
  amplifyBranch: string;
  webUrl: string;
  tableName: string;
}

// Formatos de las APIs de AWS: appId de Amplify `d[a-z0-9]+`, nombres de tabla de DynamoDB.
const APP_ID = /^d[a-z0-9]{1,19}$/;
const RAMA = /^[A-Za-z0-9][A-Za-z0-9._-]{0,254}$/;
const TABLA = /^[A-Za-z0-9_.-]{3,255}$/;

function texto(salidas: Record<string, unknown>, clave: string): string {
  const v = salidas[clave];
  if (typeof v !== 'string' || v.trim() === '') throw new Error(`Falta la salida ${clave} de ${NOMBRE_PILA}.`);
  return v.trim();
}

/** Valida todas las salidas que usan los scripts de AWS. */
export function validarSalidas(json: unknown): SalidasPasate {
  const web = variablesDesdeSalidas(json);
  const s = extraerSalidas(json);

  const amplifyAppId = texto(s, 'AmplifyAppId');
  if (!APP_ID.test(amplifyAppId)) throw new Error('AmplifyAppId no tiene el formato de un id de Amplify (d…).');
  const amplifyBranch = texto(s, 'AmplifyBranch');
  if (!RAMA.test(amplifyBranch)) throw new Error('AmplifyBranch no es un nombre de rama válido.');
  const webUrl = texto(s, 'WebUrl').replace(/\/+$/, '');
  const esperada = `https://${amplifyBranch}.${amplifyAppId}.amplifyapp.com`;
  if (webUrl !== esperada) throw new Error(`WebUrl debe ser ${esperada} (rama y app de Amplify de la misma pila).`);
  const tableName = texto(s, 'TableName');
  if (!TABLA.test(tableName)) throw new Error('TableName no es un nombre de tabla de DynamoDB válido.');

  return {
    apiUrl: web.VITE_API_URL,
    userPoolId: web.VITE_COGNITO_USER_POOL_ID,
    userPoolClientId: web.VITE_COGNITO_CLIENT_ID,
    region: web.VITE_COGNITO_REGION,
    amplifyAppId,
    amplifyBranch,
    webUrl,
    tableName,
  };
}

/** Lee y valida `infra/cdk-outputs.json` (u otra ruta). */
export async function leerSalidas(ruta: string = RUTA_SALIDAS): Promise<SalidasPasate> {
  let contenido: string;
  try {
    contenido = await readFile(ruta, 'utf8');
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') {
      throw new Error(
        `No existe ${ruta}. Se genera al desplegar con \`npm run deploy\` (cdk deploy --outputs-file cdk-outputs.json).`,
      );
    }
    throw e;
  }
  let json: unknown;
  try {
    // Sin BOM: Windows PowerShell 5 lo agrega al guardar en UTF-8.
    json = JSON.parse(contenido.replace(/^\uFEFF/, '')) as unknown;
  } catch {
    throw new Error(`${ruta} no es un JSON válido.`);
  }
  return validarSalidas(json);
}
