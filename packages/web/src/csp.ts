// Política de conexión de la web (Req. 16.11) que el build inserta en `index.html` como
// `<meta http-equiv="Content-Security-Policy">` (plugin `politicaConexionEnBuild` de vite.config.ts).
//
// La cabecera CSP de Amplify (infra/lib/pasate-stack.ts) no puede nombrar la API exacta sin un
// ciclo entre la app de Amplify y la HTTP API, así que admite cualquier execute-api de la región.
// Cuando hay dos políticas, el navegador exige ambas: la `connect-src` efectiva es la intersección,
// es decir, solo `'self'`, la API de esta pila y Cognito. `frame-ancestors` no funciona en un meta
// y por eso sigue en la cabecera; este meta solo declara `connect-src`.
import type { ConfigWeb } from './config';

/** Orígenes a los que la web puede conectarse, empezando por `'self'`. */
export function origenesConexion(config: ConfigWeb): string[] {
  if (config.modoIdentidad === 'cognito') {
    return ["'self'", new URL(config.apiUrl).origin, `https://cognito-idp.${config.cognito.region}.amazonaws.com`];
  }
  // Modo local: la API va por el proxy `/api` de Vite (mismo origen). Si se configuró una URL
  // absoluta para la API local, se admite solo ese origen.
  return /^[a-z][a-z0-9+.-]*:\/\//i.test(config.apiUrl) ? ["'self'", new URL(config.apiUrl).origin] : ["'self'"];
}

/** Valor del atributo `content` del meta: solo la directiva `connect-src`. */
export function politicaConexion(config: ConfigWeb): string {
  return `connect-src ${origenesConexion(config).join(' ')}`;
}
