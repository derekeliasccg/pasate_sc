import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// SPA estática. En local, `/api/*` se reenvía a la Pasate_API (servidor Node en 127.0.0.1:3001)
// quitando el prefijo `/api`, así la web y la API comparten origen y no hace falta CORS.
// Las variables `VITE_*` se leen de `packages/web/.env*` (no del `.env` raíz); sin archivo,
// la web usa los valores por defecto de `src/config.ts`.
export default defineConfig({
  plugins: [react()],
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
