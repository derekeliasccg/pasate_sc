// Genera `packages/web/.env.production.local` (ignorado por git) con las variables `VITE_*` del
// modo cognito a partir de las salidas de PasateStack. Lo reutiliza `deploy-web.ts` (tarea 9.7).
//
// Uso: npx tsx scripts/generar-env-web.ts --salidas <cdk-outputs.json> [--destino <archivo>]
// El JSON puede ser el de `cdk deploy --outputs-file` (`{ "PasateStack": { … } }`) o un objeto
// plano con las salidas. No contacta con AWS: solo lee el archivo y escribe el .env.
import { readFile, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { ejecutar } from './lib/cli';

export const NOMBRE_PILA = 'PasateStack';
export const REGION_POR_DEFECTO = 'us-east-1';
export const DESTINO_POR_DEFECTO = join(dirname(fileURLToPath(import.meta.url)), '..', 'packages', 'web', '.env.production.local');

export interface VariablesWebCognito {
  VITE_MODO_IDENTIDAD: 'cognito';
  VITE_API_URL: string;
  VITE_COGNITO_USER_POOL_ID: string;
  VITE_COGNITO_CLIENT_ID: string;
  VITE_COGNITO_REGION: string;
}

const REGION = /^[a-z]{2}(?:-[a-z]+)+-\d$/;
const API_URL = /^https:\/\/[a-z0-9]+\.execute-api\.([a-z]{2}(?:-[a-z]+)+-\d)\.amazonaws\.com$/;
const POOL = /^([a-z]{2}(?:-[a-z]+)+-\d)_[A-Za-z0-9]+$/;
const CLIENTE = /^[A-Za-z0-9]{1,128}$/;

function esObjeto(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function texto(salidas: Record<string, unknown>, clave: string): string {
  const v = salidas[clave];
  if (typeof v !== 'string' || v.trim() === '') throw new Error(`Falta la salida ${clave} de ${NOMBRE_PILA}.`);
  return v.trim();
}

/** Acepta `{ PasateStack: { … } }` (cdk-outputs.json) o el objeto plano de salidas. */
export function extraerSalidas(json: unknown): Record<string, unknown> {
  if (!esObjeto(json)) throw new Error('Las salidas de la pila deben ser un objeto JSON.');
  const anidadas = json[NOMBRE_PILA];
  if (esObjeto(anidadas)) return anidadas;
  if ('ApiUrl' in json) return json;
  throw new Error(`No se encontraron las salidas de ${NOMBRE_PILA} (ApiUrl, UserPoolId, UserPoolClientId, Region).`);
}

/** Valida el formato de cada salida y devuelve las variables de la web en modo cognito. */
export function variablesDesdeSalidas(json: unknown): VariablesWebCognito {
  const salidas = extraerSalidas(json);
  const region = salidas.Region === undefined ? REGION_POR_DEFECTO : texto(salidas, 'Region');
  if (!REGION.test(region)) throw new Error(`Region="${region}" no es una región de AWS.`);

  const apiUrl = texto(salidas, 'ApiUrl').replace(/\/+$/, '');
  const regionApi = API_URL.exec(apiUrl)?.[1];
  if (regionApi === undefined) {
    throw new Error('ApiUrl debe ser una URL https de API Gateway (https://<id>.execute-api.<región>.amazonaws.com).');
  }
  if (regionApi !== region) throw new Error(`ApiUrl es de la región ${regionApi}, pero Region es ${region}.`);

  const userPoolId = texto(salidas, 'UserPoolId');
  if (POOL.exec(userPoolId)?.[1] !== region) throw new Error(`UserPoolId debe tener la forma ${region}_xxxx.`);

  const clientId = texto(salidas, 'UserPoolClientId');
  if (!CLIENTE.test(clientId)) throw new Error('UserPoolClientId solo admite letras y números.');

  return {
    VITE_MODO_IDENTIDAD: 'cognito',
    VITE_API_URL: apiUrl,
    VITE_COGNITO_USER_POOL_ID: userPoolId,
    VITE_COGNITO_CLIENT_ID: clientId,
    VITE_COGNITO_REGION: region,
  };
}

export function contenidoEnvWeb(v: VariablesWebCognito): string {
  return [
    '# Generado por scripts/generar-env-web.ts desde las salidas de PasateStack. No editar ni versionar.',
    ...Object.entries(v).map(([clave, valor]) => `${clave}=${valor}`),
    '',
  ].join('\n');
}

/** Lee las salidas (objeto o ruta a cdk-outputs.json) y escribe el .env de la web. */
export async function generarEnvWeb(
  salidas: unknown,
  destino: string = DESTINO_POR_DEFECTO,
): Promise<{ destino: string; variables: VariablesWebCognito }> {
  let json = salidas;
  if (typeof salidas === 'string') {
    const contenido = await readFile(salidas, 'utf8');
    try {
      // Sin BOM: Windows PowerShell 5 lo agrega al guardar en UTF-8.
      json = JSON.parse(contenido.replace(/^\uFEFF/, '')) as unknown;
    } catch {
      throw new Error(`${salidas} no es un JSON válido.`);
    }
  }
  const variables = variablesDesdeSalidas(json);
  await writeFile(destino, contenidoEnvWeb(variables), 'utf8');
  return { destino, variables };
}

function leerOpcion(argv: readonly string[], nombre: string): string | undefined {
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i] ?? '';
    if (arg === nombre) return argv[i + 1];
    if (arg.startsWith(`${nombre}=`)) return arg.slice(nombre.length + 1);
  }
  return undefined;
}

const esPrincipal = process.argv[1] !== undefined && import.meta.url === pathToFileURL(resolve(process.argv[1])).href;
if (esPrincipal) {
  ejecutar(async () => {
    const argv = process.argv.slice(2);
    const salidas = leerOpcion(argv, '--salidas');
    if (!salidas) throw new Error('Indica el archivo de salidas con --salidas <cdk-outputs.json>.');
    const { destino } = await generarEnvWeb(resolve(salidas), resolve(leerOpcion(argv, '--destino') ?? DESTINO_POR_DEFECTO));
    console.log(`Variables de la web escritas en ${destino}.`);
  });
}
