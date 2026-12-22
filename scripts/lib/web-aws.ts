// Publicación de la Pasate_Web en Amplify Hosting sin Git (Req. 16.2), en tres llamadas:
// `CreateDeployment` (devuelve `jobId` y una URL firmada de subida) → `PUT` del zip a esa URL →
// `StartDeployment`, y luego `GetJob` hasta `SUCCEED` o `FAILED`.
// La URL firmada da permiso de escritura temporal: nunca se imprime.
import { readdir, readFile, stat } from 'node:fs/promises';
import { join, relative, sep } from 'node:path';
import { CreateDeploymentCommand, GetJobCommand, StartDeploymentCommand } from '@aws-sdk/client-amplify';
import { strFromU8, unzipSync, zipSync, type Zippable } from 'fflate';
import type { Enviador } from './aws';

const META_POLITICA = /<meta http-equiv="Content-Security-Policy" content="([^"]*)"/g;

/** Entidades que Vite usa al serializar atributos (`'` se escribe `&#39;`). */
function decodificarAtributo(valor: string): string {
  return valor.replaceAll('&#39;', "'").replaceAll('&quot;', '"').replaceAll('&amp;', '&');
}

/**
 * Comprueba, antes de publicar, que el `index.html` del zip trae el meta CSP del build
 * (packages/web/src/csp.ts) con `connect-src` exactamente igual a `'self'`, el origen de la API de
 * la pila y Cognito de la región (Req. 16.11). La cabecera de Amplify admite cualquier execute-api
 * de la región; la restricción final depende de este meta, así que sin él no se publica.
 */
export function verificarPoliticaConexion(zip: Uint8Array, destino: { apiUrl: string; region: string }): void {
  const archivos = unzipSync(zip, { filter: (f) => f.name === 'index.html' });
  const indice = archivos['index.html'];
  if (!indice) throw new Error('El zip de la web no tiene index.html.');
  const politicas = [...strFromU8(indice).matchAll(META_POLITICA)].map((m) => decodificarAtributo(m[1] ?? ''));
  const esperada = `connect-src 'self' ${new URL(destino.apiUrl).origin} https://cognito-idp.${destino.region}.amazonaws.com`;
  if (politicas.length !== 1 || politicas[0] !== esperada) {
    throw new Error(
      `El index.html del build no trae la política de conexión esperada (${esperada}). ` +
        'Revisa packages/web/.env.production.local y vuelve a ejecutar el build.',
    );
  }
}

/**
 * Entorno del `vite build` de deploy-web: el del proceso sin ninguna `VITE_*` heredada (el `.env`
 * raíz trae las del modo local y Vite da prioridad a las variables del proceso sobre los `.env`
 * de la web) más las variables cognito generadas desde las salidas de la pila.
 */
export function entornoBuildWeb<V extends { readonly [K in keyof V]: string }>(env: NodeJS.ProcessEnv, variables: V): NodeJS.ProcessEnv {
  const limpio = Object.fromEntries(Object.entries(env).filter(([nombre]) => !nombre.startsWith('VITE_')));
  return { ...limpio, ...variables };
}

/**
 * Comprime el contenido de `dir` (no la carpeta) en un zip: `index.html` queda en la raíz y las
 * rutas usan `/` en cualquier sistema operativo. Lanza si falta `index.html`.
 */
export async function comprimirDirectorio(dir: string): Promise<Uint8Array> {
  try {
    await stat(join(dir, 'index.html'));
  } catch {
    throw new Error(`No existe ${join(dir, 'index.html')}: el build de la web no generó la SPA.`);
  }
  const archivos: Zippable = {};
  const entradas = await readdir(dir, { recursive: true, withFileTypes: true });
  for (const entrada of entradas) {
    if (!entrada.isFile()) continue;
    const completa = join(entrada.parentPath, entrada.name);
    const ruta = relative(dir, completa).split(sep).join('/');
    archivos[ruta] = await readFile(completa);
  }
  return zipSync(archivos, { level: 9 });
}

export type EstadoTrabajo = 'PENDING' | 'PROVISIONING' | 'RUNNING' | 'FAILED' | 'SUCCEED' | 'CANCELLING' | 'CANCELLED';

export interface DependenciasPublicarWeb {
  amplify: Enviador;
  fetch: (url: string, init: { method: string; body: Uint8Array; headers: Record<string, string> }) => Promise<{ ok: boolean; status: number }>;
  esperar?: (ms: number) => Promise<void>;
  /** Milisegundos desde un origen fijo (p. ej. `Date.now`). */
  reloj?: () => number;
  log?: (linea: string) => void;
  intervaloMs?: number;
  plazoMs?: number;
}

export interface DestinoWeb {
  appId: string;
  rama: string;
}

/** Sube el zip a Amplify Hosting y espera a que el despliegue termine (plazo de 5 minutos). */
export async function publicarEnAmplify(
  deps: DependenciasPublicarWeb,
  destino: DestinoWeb,
  zip: Uint8Array,
): Promise<{ jobId: string }> {
  const log = deps.log ?? (() => undefined);
  const esperar = deps.esperar ?? ((ms) => new Promise<void>((r) => setTimeout(r, ms)));
  const reloj = deps.reloj ?? Date.now;
  const intervalo = deps.intervaloMs ?? 5_000;
  const plazo = deps.plazoMs ?? 5 * 60_000;
  const { appId, rama } = destino;

  const creado = (await deps.amplify.send(new CreateDeploymentCommand({ appId, branchName: rama }))) as {
    jobId?: string;
    zipUploadUrl?: string;
  };
  if (!creado.jobId || !creado.zipUploadUrl) throw new Error('Amplify no devolvió jobId ni URL de subida.');
  const jobId = creado.jobId;
  log(`Despliegue ${jobId} creado; subiendo ${Math.round(zip.byteLength / 1024)} KB.`);

  const subida = await deps.fetch(creado.zipUploadUrl, {
    method: 'PUT',
    body: zip,
    headers: { 'Content-Type': 'application/zip' },
  });
  if (!subida.ok) throw new Error(`La subida del zip a Amplify falló con estado ${subida.status}.`);

  await deps.amplify.send(new StartDeploymentCommand({ appId, branchName: rama, jobId }));
  log(`Despliegue ${jobId} iniciado; esperando a Amplify.`);

  const limite = reloj() + plazo;
  for (;;) {
    const r = (await deps.amplify.send(new GetJobCommand({ appId, branchName: rama, jobId }))) as {
      job?: { summary?: { status?: string } };
    };
    const estado = r.job?.summary?.status as EstadoTrabajo | undefined;
    if (estado === 'SUCCEED') return { jobId };
    if (estado === 'FAILED' || estado === 'CANCELLED' || estado === 'CANCELLING') {
      throw new Error(`El despliegue ${jobId} de Amplify terminó en ${estado}. Revisa el trabajo en la consola de Amplify.`);
    }
    if (reloj() >= limite) {
      throw new Error(`El despliegue ${jobId} de Amplify no terminó en ${Math.round(plazo / 60_000)} minutos (último estado: ${estado ?? 'desconocido'}).`);
    }
    await esperar(intervalo);
  }
}
