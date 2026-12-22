// Despliegue de la web sin red: zip de `dist` y secuencia de Amplify con clientes simulados.
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { CreateDeploymentCommand, GetJobCommand, StartDeploymentCommand } from '@aws-sdk/client-amplify';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { variablesDesdeSalidas } from '../generar-env-web';
import { ejecutarNpm } from './proceso';
import { RAIZ_REPO } from './salidas';
import {
  comprimirDirectorio,
  entornoBuildWeb,
  publicarEnAmplify,
  verificarPoliticaConexion,
  type DependenciasPublicarWeb,
} from './web-aws';

let dist: string;
beforeAll(async () => {
  dist = await mkdtemp(join(tmpdir(), 'pasate-dist-'));
  await mkdir(join(dist, 'assets', 'fuentes'), { recursive: true });
  await writeFile(join(dist, 'index.html'), '<!doctype html><title>Pásate</title>');
  await writeFile(join(dist, 'assets', 'index-abc.js'), 'console.log(1)');
  await writeFile(join(dist, 'assets', 'fuentes', 'letra.woff2'), Buffer.from([1, 2, 3]));
});
afterAll(async () => {
  await rm(dist, { recursive: true, force: true });
});

const DESTINO = { appId: 'd1a2b3c4d5e6f7', rama: 'main' };
const URL_SUBIDA = 'https://amplify-subidas.example/zip?firma=secreta';

function amplifyCon(estados: string[]) {
  const llamadas: Array<{ comando: string; input: Record<string, unknown> }> = [];
  const amplify = {
    async send(c: unknown) {
      const cmd = c as { input: Record<string, unknown> };
      llamadas.push({ comando: (c as object).constructor.name, input: cmd.input });
      if (c instanceof CreateDeploymentCommand) return { jobId: '7', zipUploadUrl: URL_SUBIDA };
      if (c instanceof StartDeploymentCommand) return { jobSummary: { jobId: '7', status: 'PENDING' } };
      if (c instanceof GetJobCommand) return { job: { summary: { status: estados.shift() ?? 'RUNNING' } } };
      throw new Error('comando inesperado');
    },
  };
  return { amplify, llamadas };
}

describe('comprimirDirectorio', () => {
  it('R16.2 el zip tiene index.html en la raíz y rutas con /', async () => {
    const archivos = unzipSync(await comprimirDirectorio(dist));
    expect(Object.keys(archivos).sort()).toEqual(['assets/fuentes/letra.woff2', 'assets/index-abc.js', 'index.html']);
    expect(strFromU8(archivos['index.html'] as Uint8Array)).toContain('Pásate');
    expect(Object.keys(archivos).some((r) => r.includes('\\'))).toBe(false);
  });

  it('R16.2 falla si el build no generó index.html', async () => {
    await expect(comprimirDirectorio(join(dist, 'assets'))).rejects.toThrow(/index\.html/);
  });
});

describe('entornoBuildWeb', () => {
  it('R16.2 quita las VITE_* heredadas y usa las del modo cognito', () => {
    const entorno = entornoBuildWeb(
      { PATH: '/bin', VITE_MODO_IDENTIDAD: 'local', VITE_API_URL: '/api', VITE_OTRA: 'x' },
      { VITE_MODO_IDENTIDAD: 'cognito', VITE_API_URL: 'https://abc123defg.execute-api.us-east-1.amazonaws.com' },
    );
    expect(entorno).toEqual({
      PATH: '/bin',
      VITE_MODO_IDENTIDAD: 'cognito',
      VITE_API_URL: 'https://abc123defg.execute-api.us-east-1.amazonaws.com',
    });
  });
});

describe('verificarPoliticaConexion', () => {
  const DESTINO_API = { apiUrl: 'https://abc123defg.execute-api.us-east-1.amazonaws.com', region: 'us-east-1' };

  // Mismo build que ejecuta deploy-web (`npm run build -w @pasate/web`), con las variables
  // ficticias del modo cognito en el entorno (tienen prioridad sobre los .env de la web) y otra
  // carpeta de salida para no tocar `packages/web/dist`.
  it('R16.11 el zip de deploy-web incluye el index.html con el meta CSP de la API exacta', async () => {
    // Ruta relativa a packages/web con caracteres simples (ejecutarNpm valida los argumentos).
    const relativa = `../../node_modules/.cache/pasate-web-csp-${process.pid}`;
    const salida = join(RAIZ_REPO, 'node_modules', '.cache', `pasate-web-csp-${process.pid}`);
    try {
      // Mismo entorno que deploy-web, con las VITE_* del modo local que trae el `.env` raíz.
      const entorno = entornoBuildWeb(
        { ...process.env, VITE_MODO_IDENTIDAD: 'local', VITE_API_URL: '/api' },
        variablesDesdeSalidas({
          ApiUrl: DESTINO_API.apiUrl,
          UserPoolId: 'us-east-1_Ficticio01',
          UserPoolClientId: '1a2b3c4d5e6f7g8h9i0jklmnop',
          Region: 'us-east-1',
        }),
      );
      await ejecutarNpm(['run', 'build', '-w', '@pasate/web', '--', '--outDir', relativa, '--emptyOutDir'], RAIZ_REPO, entorno);
      const zip = await comprimirDirectorio(salida);
      // Vite escribe las comillas simples del atributo como `&#39;`.
      const indice = strFromU8(unzipSync(zip)['index.html'] as Uint8Array).replaceAll('&#39;', "'");
      expect(indice).toContain(
        `<meta http-equiv="Content-Security-Policy" content="connect-src 'self' ${DESTINO_API.apiUrl} https://cognito-idp.us-east-1.amazonaws.com"`,
      );
      expect(() => verificarPoliticaConexion(zip, DESTINO_API)).not.toThrow();
      // Otra API de la región no pasa la comprobación.
      expect(() =>
        verificarPoliticaConexion(zip, { ...DESTINO_API, apiUrl: 'https://otra000000.execute-api.us-east-1.amazonaws.com' }),
      ).toThrow(/política de conexión/);
    } finally {
      await rm(salida, { recursive: true, force: true });
    }
  }, 180_000);

  it('R16.11 un index.html sin el meta o con un comodín impide publicar', async () => {
    const sinMeta = await comprimirDirectorio(dist);
    expect(() => verificarPoliticaConexion(sinMeta, DESTINO_API)).toThrow(/política de conexión/);
    const conComodin = zipSync({
      'index.html': strToU8(
        `<head><meta http-equiv="Content-Security-Policy" content="connect-src 'self' https://*.execute-api.us-east-1.amazonaws.com https://cognito-idp.us-east-1.amazonaws.com"></head>`,
      ),
    });
    expect(() => verificarPoliticaConexion(conComodin, DESTINO_API)).toThrow(/política de conexión/);
  });
});

describe('publicarEnAmplify', () => {
  it('R16.2 CreateDeployment → PUT del zip → StartDeployment → GetJob hasta SUCCEED, sin imprimir la URL firmada', async () => {
    const { amplify, llamadas } = amplifyCon(['PENDING', 'RUNNING', 'SUCCEED']);
    const subidas: Array<{ url: string; method: string; body: Uint8Array; headers: Record<string, string> }> = [];
    const esperas: number[] = [];
    const lineas: string[] = [];
    const deps: DependenciasPublicarWeb = {
      amplify,
      fetch: async (url, init) => {
        subidas.push({ url, ...init });
        llamadas.push({ comando: 'PUT', input: {} });
        return { ok: true, status: 200 };
      },
      esperar: async (ms) => {
        esperas.push(ms);
      },
      log: (l) => lineas.push(l),
    };
    const zip = await comprimirDirectorio(dist);
    expect(await publicarEnAmplify(deps, DESTINO, zip)).toEqual({ jobId: '7' });

    expect(llamadas.map((l) => l.comando)).toEqual([
      'CreateDeploymentCommand',
      'PUT',
      'StartDeploymentCommand',
      'GetJobCommand',
      'GetJobCommand',
      'GetJobCommand',
    ]);
    expect(llamadas[0]?.input).toEqual({ appId: DESTINO.appId, branchName: 'main' });
    expect(llamadas[2]?.input).toEqual({ appId: DESTINO.appId, branchName: 'main', jobId: '7' });
    expect(subidas).toEqual([{ url: URL_SUBIDA, method: 'PUT', body: zip, headers: { 'Content-Type': 'application/zip' } }]);
    expect(esperas).toEqual([5000, 5000]);
    expect(lineas.join('\n')).not.toContain('firma=secreta');
  });

  it('R16.2 un trabajo FAILED, una subida rechazada o el plazo vencido terminan con error', async () => {
    const zip = new Uint8Array([1]);
    const fallido = amplifyCon(['RUNNING', 'FAILED']);
    await expect(
      publicarEnAmplify({ amplify: fallido.amplify, fetch: async () => ({ ok: true, status: 200 }), esperar: async () => undefined }, DESTINO, zip),
    ).rejects.toThrow(/FAILED/);

    const rechazada = amplifyCon([]);
    await expect(
      publicarEnAmplify({ amplify: rechazada.amplify, fetch: async () => ({ ok: false, status: 403 }) }, DESTINO, zip),
    ).rejects.toThrow(/403/);
    expect(rechazada.llamadas.map((l) => l.comando)).toEqual(['CreateDeploymentCommand']);

    let t = 0;
    const lento = amplifyCon([]);
    await expect(
      publicarEnAmplify(
        {
          amplify: lento.amplify,
          fetch: async () => ({ ok: true, status: 200 }),
          esperar: async (ms) => {
            t += ms;
          },
          reloj: () => t,
        },
        DESTINO,
        zip,
      ),
    ).rejects.toThrow(/no terminó en 5 minutos/);
  });
});
