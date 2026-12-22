// Configuración de la web a partir de las variables `VITE_*` del build.
//
// - Modo `local` (por defecto): la API va por el proxy `/api` de Vite y la identidad es la
//   Identidad_Local. No usa ninguna variable de Cognito.
// - Modo `cognito` (AWS): `VITE_API_URL` absoluta en https y las tres variables de Cognito,
//   que genera `scripts/generar-env-web.ts` desde las salidas de PasateStack. Si falta alguna,
//   `leerConfiguracion` lanza un error claro al arrancar.

export type ModoIdentidad = 'local' | 'cognito';

export interface ConfigCognito {
  userPoolId: string;
  userPoolClientId: string;
  region: string;
}

export type ConfigWeb =
  | { modoIdentidad: 'local'; apiUrl: string }
  | { modoIdentidad: 'cognito'; apiUrl: string; cognito: ConfigCognito };

/** Variables `VITE_*` que lee la web (subconjunto de `import.meta.env`). */
export interface VariablesWeb {
  readonly VITE_API_URL?: string;
  readonly VITE_MODO_IDENTIDAD?: string;
  readonly VITE_COGNITO_USER_POOL_ID?: string;
  readonly VITE_COGNITO_CLIENT_ID?: string;
  readonly VITE_COGNITO_REGION?: string;
}

export const REGION_COGNITO_POR_DEFECTO = 'us-east-1';

const FORMATO_REGION = /^[a-z]{2}(-[a-z]+)+-\d$/;
const FORMATO_POOL = /^([a-z]{2}(?:-[a-z]+)+-\d)_[A-Za-z0-9]+$/;
const FORMATO_CLIENTE = /^[A-Za-z0-9]{1,128}$/;

/** Quita la barra final para poder concatenar rutas (`/api` + `/eventos`). */
function sinBarraFinal(url: string): string {
  return url.endsWith('/') ? url.slice(0, -1) : url;
}

function valor(v: string | undefined): string {
  return v?.trim() ?? '';
}

function errorConfig(detalle: string): Error {
  return new Error(`Configuración de la web incompleta: ${detalle}`);
}

export function leerConfiguracion(env: VariablesWeb): ConfigWeb {
  const modo = valor(env.VITE_MODO_IDENTIDAD) || 'local';
  if (modo === 'local') {
    return { modoIdentidad: 'local', apiUrl: sinBarraFinal(valor(env.VITE_API_URL) || '/api') };
  }
  if (modo !== 'cognito') {
    throw errorConfig(`VITE_MODO_IDENTIDAD="${modo}" no es válido. Usa "local" o "cognito".`);
  }

  const faltan = (['VITE_API_URL', 'VITE_COGNITO_USER_POOL_ID', 'VITE_COGNITO_CLIENT_ID'] as const).filter(
    (nombre) => valor(env[nombre]) === '',
  );
  if (faltan.length > 0) {
    throw errorConfig(
      `en modo cognito faltan ${faltan.join(', ')}. Genera packages/web/.env.production.local con ` +
        'scripts/generar-env-web.ts a partir de las salidas de PasateStack.',
    );
  }

  const apiUrl = sinBarraFinal(valor(env.VITE_API_URL));
  let url: URL;
  try {
    url = new URL(apiUrl);
  } catch {
    throw errorConfig('en modo cognito VITE_API_URL debe ser una URL absoluta (https://…).');
  }
  if (url.protocol !== 'https:') throw errorConfig('en modo cognito VITE_API_URL debe usar https.');

  const region = valor(env.VITE_COGNITO_REGION) || REGION_COGNITO_POR_DEFECTO;
  if (!FORMATO_REGION.test(region)) throw errorConfig(`VITE_COGNITO_REGION="${region}" no es una región de AWS.`);
  const userPoolId = valor(env.VITE_COGNITO_USER_POOL_ID);
  const regionPool = FORMATO_POOL.exec(userPoolId)?.[1];
  if (regionPool !== region) {
    throw errorConfig(`VITE_COGNITO_USER_POOL_ID debe tener la forma ${region}_xxxx.`);
  }
  const userPoolClientId = valor(env.VITE_COGNITO_CLIENT_ID);
  if (!FORMATO_CLIENTE.test(userPoolClientId)) {
    throw errorConfig('VITE_COGNITO_CLIENT_ID solo admite letras y números.');
  }

  return { modoIdentidad: 'cognito', apiUrl, cognito: { userPoolId, userPoolClientId, region } };
}
