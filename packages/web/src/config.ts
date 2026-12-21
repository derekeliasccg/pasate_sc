// Configuración de la web a partir de las variables `VITE_*` del build.

/** Quita la barra final para poder concatenar rutas (`/api` + `/eventos`). */
function sinBarraFinal(url: string): string {
  return url.endsWith('/') ? url.slice(0, -1) : url;
}

export const API_URL = sinBarraFinal(import.meta.env.VITE_API_URL?.trim() || '/api');
export const MODO_IDENTIDAD = import.meta.env.VITE_MODO_IDENTIDAD?.trim() || 'local';
