// Despliegue de la web sin red: zip de `dist` y secuencia de Amplify con clientes simulados.
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { CreateDeploymentCommand, GetJobCommand, StartDeploymentCommand } from '@aws-sdk/client-amplify';
import { strFromU8, unzipSync } from 'fflate';
import { comprimirDirectorio, publicarEnAmplify, type DependenciasPublicarWeb } from './web-aws';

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
