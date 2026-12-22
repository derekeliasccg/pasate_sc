// Medición del JavaScript inicial de la Pasate_Web (Req. 21.3). Función de E/S mínima: lee `index.html`
// y los archivos .js que carga al abrir la página. Lo usan `scripts/check-bundle.ts` y sus pruebas.
import { readFile } from 'node:fs/promises';
import { join, posix } from 'node:path';
import { gzipSync } from 'node:zlib';

/** Límite del Req. 21.3: 200 KB (1 KB = 1024 bytes) de JavaScript inicial comprimido con gzip. */
export const LIMITE_BYTES_GZIP = 200 * 1024;

export interface ArchivoMedido {
  /** Ruta tal como aparece en `index.html`, sin parámetros de consulta. */
  ruta: string;
  bytes: number;
  gzip: number;
  /** `script` si lo carga un `<script type="module">`; `precarga` si es un `<link rel="modulepreload">`. */
  origen: 'script' | 'precarga';
}

export interface InformeBundle {
  archivos: ArchivoMedido[];
  totalBytes: number;
  totalGzip: number;
  limite: number;
  ok: boolean;
}

/** Atributos de una etiqueta, en minúsculas y sin importar el orden ni el tipo de comillas. */
function atributos(etiqueta: string): Map<string, string> {
  const mapa = new Map<string, string>();
  for (const m of etiqueta.matchAll(/([a-zA-Z_:][\w:.-]*)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+)))?/g)) {
    const nombre = (m[1] ?? '').toLowerCase();
    if (!mapa.has(nombre)) mapa.set(nombre, m[2] ?? m[3] ?? m[4] ?? '');
  }
  return mapa;
}

/** Ruta local dentro de `dist` o `null` si es un recurso externo o no es un .js. */
function rutaLocal(url: string): string | null {
  const limpia = url.split(/[?#]/)[0] ?? '';
  if (limpia === '' || /^([a-z][a-z0-9+.-]*:)?\/\//i.test(limpia) || /^[a-z][a-z0-9+.-]*:/i.test(limpia)) return null;
  if (!/\.m?js$/i.test(limpia)) return null;
  return posix.normalize(limpia).replace(/^(\.\/|\/)+/, '');
}

/**
 * Archivos de JavaScript que el navegador pide al abrir la página: los `<script type="module" src>` y
 * los `<link rel="modulepreload" href>` del HTML (Vite lista ahí los módulos estáticos del arranque).
 * Los módulos que se cargan con `import()` bajo demanda no cuentan: no son carga inicial.
 */
export function archivosIniciales(html: string): Array<{ ruta: string; origen: ArchivoMedido['origen'] }> {
  const salida = new Map<string, ArchivoMedido['origen']>();
  for (const m of html.matchAll(/<script\b[^>]*>/gi)) {
    const a = atributos(m[0]);
    if ((a.get('type') ?? '').toLowerCase() !== 'module' || !a.has('src')) continue;
    const ruta = rutaLocal(a.get('src') ?? '');
    if (ruta && !salida.has(ruta)) salida.set(ruta, 'script');
  }
  for (const m of html.matchAll(/<link\b[^>]*>/gi)) {
    const a = atributos(m[0]);
    const rel = (a.get('rel') ?? '').toLowerCase().split(/\s+/);
    if (!rel.includes('modulepreload')) continue;
    const ruta = rutaLocal(a.get('href') ?? '');
    if (ruta && !salida.has(ruta)) salida.set(ruta, 'precarga');
  }
  return [...salida].map(([ruta, origen]) => ({ ruta, origen }));
}

/** Suma el JavaScript inicial de `dist` comprimido con gzip (nivel por defecto de zlib) y lo compara con `limite`. */
export async function medirBundle(dist: string, limite: number = LIMITE_BYTES_GZIP): Promise<InformeBundle> {
  let html: string;
  try {
    html = await readFile(join(dist, 'index.html'), 'utf8');
  } catch {
    throw new Error(`No se encontró ${join(dist, 'index.html')}. Construye la web primero con \`npm run build:web\`.`);
  }
  const iniciales = archivosIniciales(html);
  if (iniciales.length === 0) {
    throw new Error('El index.html no carga ningún <script type="module">: no hay JavaScript inicial que medir.');
  }
  const archivos: ArchivoMedido[] = [];
  for (const { ruta, origen } of iniciales) {
    let contenido: Buffer;
    try {
      contenido = await readFile(join(dist, ...ruta.split('/')));
    } catch {
      throw new Error(`El index.html referencia ${ruta}, pero el archivo no existe en ${dist}.`);
    }
    archivos.push({ ruta, bytes: contenido.length, gzip: gzipSync(contenido).length, origen });
  }
  const totalBytes = archivos.reduce((s, a) => s + a.bytes, 0);
  const totalGzip = archivos.reduce((s, a) => s + a.gzip, 0);
  return { archivos, totalBytes, totalGzip, limite, ok: totalGzip <= limite };
}

const kb = (n: number) => `${(n / 1024).toFixed(1)} KB`;

/** Texto para la consola: desglose por archivo, total y veredicto. */
export function formatearInforme(r: InformeBundle): string {
  const filas = r.archivos.map((a) => `  ${a.ruta.padEnd(36)} ${kb(a.bytes).padStart(10)} → ${kb(a.gzip).padStart(9)} gzip  (${a.origen})`);
  return [
    'JavaScript inicial de la Pasate_Web:',
    ...filas,
    `  ${'Total'.padEnd(36)} ${kb(r.totalBytes).padStart(10)} → ${kb(r.totalGzip).padStart(9)} gzip`,
    r.ok
      ? `OK: ${kb(r.totalGzip)} gzip, dentro del límite de ${kb(r.limite)}.`
      : `FALLA: ${kb(r.totalGzip)} gzip supera el límite de ${kb(r.limite)} por ${kb(r.totalGzip - r.limite)}.`,
  ].join('\n');
}
