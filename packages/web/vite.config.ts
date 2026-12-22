import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vite';
import { leerConfiguracion } from './src/config';
import { politicaConexion } from './src/csp';

/**
 * Inserta en el `index.html` del build un `<meta http-equiv="Content-Security-Policy">` con la
 * `connect-src` exacta (src/csp.ts): en modo cognito, `'self'`, el origen de `VITE_API_URL` y
 * Cognito; en modo local, `'self'`. Lee las mismas variables `VITE_*` que la app, así que una
 * configuración cognito inválida hace fallar el build. No se aplica en el servidor de desarrollo.
 */
function politicaConexionEnBuild(): Plugin {
  let politica = '';
  return {
    name: 'pasate:politica-conexion',
    apply: 'build',
    configResolved(config) {
      politica = politicaConexion(leerConfiguracion(config.env));
    },
    transformIndexHtml() {
      return [
        {
          tag: 'meta',
          attrs: { 'http-equiv': 'Content-Security-Policy', content: politica },
          injectTo: 'head-prepend',
        },
      ];
    },
  };
}

// SPA estática. En local, `/api/*` se reenvía a la Pasate_API (servidor Node en 127.0.0.1:3001)
// quitando el prefijo `/api`, así la web y la API comparten origen y no hace falta CORS.
// Las variables `VITE_*` se leen de `packages/web/.env*` (no del `.env` raíz); sin archivo,
// la web usa los valores por defecto de `src/config.ts`.
export default defineConfig({
  plugins: [react(), politicaConexionEnBuild()],
  server: {
    host: 'localhost',
    port: 5173,
    strictPort: true,
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:3001',
        changeOrigin: true,
        rewrite: (ruta) => ruta.replace(/^\/api/, ''),
      },
    },
  },
});
