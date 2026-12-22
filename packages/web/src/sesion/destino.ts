// Destino tras iniciar sesión o registrarse (Req. 7.12, 7.13). `sanitizarDestino` del core solo
// acepta rutas internas; la raíz y las pantallas públicas (/ingresar, /registro) llevan al Catálogo.
import { sanitizarDestino } from '@pasate/core';

export const RUTA_INICIO = '/catalogo';

/** Ruta a abrir cuando la Sesion queda activa. */
export function rutaTrasIngresar(destino: string | null): string {
  const ruta = sanitizarDestino(destino);
  if (ruta === '/' || /^\/(?:ingresar|registro)(?:[/?#]|$)/.test(ruta)) return RUTA_INICIO;
  return ruta;
}

/** Sufijo `?destino=…` para enlazar entre /ingresar y /registro sin perder el destino. */
export function consultaDestino(destino: string | null): string {
  return destino ? `?destino=${encodeURIComponent(destino)}` : '';
}
