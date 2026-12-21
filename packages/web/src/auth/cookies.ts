// Almacenamiento del Token_Acceso en una cookie (Req. 1.3): nunca en localStorage ni sessionStorage.
//
// Atributos: `Secure`, `SameSite=Strict`, `Path=/` y `Max-Age` de 60 minutos (la validez del
// Token_Acceso). `Secure` también funciona en `http://localhost`: los navegadores tratan
// localhost como contexto seguro y aceptan la cookie sin HTTPS durante el desarrollo.
// La cookie la escribe JavaScript, así que no puede ser HttpOnly; la protegen SameSite=Strict
// y la CSP de Amplify (tarea 9.4).

export const NOMBRE_COOKIE_TOKEN = 'pasate_token';
export const DURACION_COOKIE_SEGUNDOS = 60 * 60;

/** Lo único que se necesita del `document`: permite probar los atributos exactos. */
export interface DocumentoCookies {
  cookie: string;
}

const ATRIBUTOS = 'Path=/; Secure; SameSite=Strict';

export function guardarTokenEnCookie(token: string, doc: DocumentoCookies = document): void {
  doc.cookie = `${NOMBRE_COOKIE_TOKEN}=${encodeURIComponent(token)}; Max-Age=${DURACION_COOKIE_SEGUNDOS}; ${ATRIBUTOS}`;
}

export function leerTokenDeCookie(doc: DocumentoCookies = document): string | null {
  for (const parte of doc.cookie.split(';')) {
    const [nombre, ...resto] = parte.trim().split('=');
    if (nombre !== NOMBRE_COOKIE_TOKEN) continue;
    const valor = resto.join('=');
    if (valor === '') return null;
    try {
      return decodeURIComponent(valor);
    } catch {
      return null;
    }
  }
  return null;
}

export function borrarTokenDeCookie(doc: DocumentoCookies = document): void {
  doc.cookie = `${NOMBRE_COOKIE_TOKEN}=; Max-Age=0; ${ATRIBUTOS}`;
}
