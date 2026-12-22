// Proyecto `web-build` de Vitest (entorno node, sin el `setupFiles` de jsdom).
// Build real de la web (vite build) en una carpeta temporal, con variables ficticias en un
// `envDir` temporal para no leer `packages/web/.env*`. Comprueba el meta CSP de `index.html`
// (Req. 16.11). La cabecera de Amplify (infra/test/pasate-stack.aserciones.test.ts) remite aquí.
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';
import { afterAll, describe, expect, it } from 'vitest';
import { politicaConexion } from './csp';

const RAIZ_WEB = fileURLToPath(new URL('..', import.meta.url));
const API_URL = 'https://abc123defg.execute-api.us-east-1.amazonaws.com';
const COGNITO = {
  VITE_MODO_IDENTIDAD: 'cognito',
  VITE_API_URL: API_URL,
  VITE_COGNITO_USER_POOL_ID: 'us-east-1_Ficticio01',
  VITE_COGNITO_CLIENT_ID: '1a2b3c4d5e6f7g8h9i0jklmnop',
  VITE_COGNITO_REGION: 'us-east-1',
};
const META = /<meta http-equiv="Content-Security-Policy" content="([^"]*)"/g;

const temporales: string[] = [];
afterAll(async () => {
  for (const dir of temporales) await rm(dir, { recursive: true, force: true });
});

/** Construye la web con las variables dadas y devuelve el `index.html` generado. */
async function construir(variables: Record<string, string>): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'pasate-web-csp-'));
  temporales.push(dir);
  const envDir = join(dir, 'env');
  await mkdir(envDir);
  const lineas = Object.entries(variables).map(([k, v]) => `${k}=${v}`);
  await writeFile(join(envDir, '.env.production'), `${lineas.join('\n')}\n`, 'utf8');
  const outDir = join(dir, 'dist');
  // Las `VITE_*` del proceso tienen prioridad sobre los .env en Vite (y Vitest puede haberlas
  // cargado del entorno): se retiran durante el build para que solo cuenten las de `envDir`.
  const previas = Object.entries(process.env).filter(([k]) => k.startsWith('VITE_'));
  for (const [k] of previas) delete process.env[k];
  try {
    await build({
      root: RAIZ_WEB,
      configFile: join(RAIZ_WEB, 'vite.config.ts'),
      envDir,
      mode: 'production',
      logLevel: 'silent',
      build: { outDir, emptyOutDir: true },
    });
  } finally {
    for (const [k, v] of previas) process.env[k] = v;
  }
  return readFile(join(outDir, 'index.html'), 'utf8');
}

// Vite escribe las comillas simples del atributo como `&#39;`; el navegador las decodifica.
const politicas = (html: string) => [...html.matchAll(META)].map((m) => m[1]!.replaceAll('&#39;', "'"));

describe('meta CSP del build', () => {
  it('R16.11 en modo cognito el index.html limita connect-src a la API exacta y Cognito, sin comodines', async () => {
    const html = await construir(COGNITO);
    expect(politicas(html)).toEqual([
      `connect-src 'self' ${API_URL} https://cognito-idp.us-east-1.amazonaws.com`,
    ]);
    expect(politicas(html)[0]).not.toContain('*');
    // El meta va antes de cualquier script para regir todas las conexiones.
    expect(html.indexOf('Content-Security-Policy')).toBeLessThan(html.indexOf('<script'));
  }, 120_000);

  it('R16.11 en modo local el index.html solo admite el propio origen', async () => {
    const html = await construir({ VITE_MODO_IDENTIDAD: 'local', VITE_API_URL: '/api' });
    expect(politicas(html)).toEqual(["connect-src 'self'"]);
    expect(html).not.toMatch(/https?:\/\//);
  }, 120_000);

  it('R16.11 una API local absoluta solo agrega su origen', () => {
    expect(politicaConexion({ modoIdentidad: 'local', apiUrl: 'http://127.0.0.1:3001/ruta' })).toBe(
      "connect-src 'self' http://127.0.0.1:3001",
    );
  });
});
