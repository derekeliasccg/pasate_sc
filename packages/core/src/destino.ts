// Destino de retorno tras el inicio de sesión (Req. 7.13). Función pura.

/** Ruta usada cuando el destino recibido no es una ruta interna. */
export const DESTINO_POR_DEFECTO = '/';

// Caracteres de control C0 (U+0000–U+001F) y DEL (U+007F).
const RE_CONTROL = /[\u0000-\u001f\u007f]/;

/**
 * Ruta interna: empieza con un solo `/` (el segundo carácter no es `/` ni `\`), no contiene `\`
 * ni caracteres de control. Así se descartan `//host` y `/\host`, que el navegador trata como
 * URL de otro origen, y cualquier esquema (`https:`, `javascript:`), que no empieza con `/`.
 */
function esRutaInterna(ruta: string): boolean {
  if (!ruta.startsWith('/')) return false;
  if (ruta[1] === '/' || ruta[1] === '\\') return false;
  return !ruta.includes('\\') && !RE_CONTROL.test(ruta);
}

/**
 * Devuelve `destino` si es una ruta interna de la Pasate_Web, tanto tal cual como tras
 * decodificarlo con `decodeURIComponent` (un `%2F%2F` o `%5C` codificado no pasa). Si no lo es,
 * si está vacío o si la decodificación falla, devuelve `/`.
 */
export function sanitizarDestino(destino: string | null | undefined): string {
  if (typeof destino !== 'string' || !esRutaInterna(destino)) return DESTINO_POR_DEFECTO;
  let decodificado: string;
  try {
    decodificado = decodeURIComponent(destino);
  } catch {
    return DESTINO_POR_DEFECTO;
  }
  return esRutaInterna(decodificado) ? destino : DESTINO_POR_DEFECTO;
}
