import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { archivosIniciales, formatearInforme, LIMITE_BYTES_GZIP, medirBundle } from './bundle';

const HTML_VITE = `<!doctype html><html lang="es"><head>
<meta charset="UTF-8" />
<script type="module" crossorigin src="/assets/index-AbC123.js"></script>
<link rel="modulepreload" crossorigin href="/assets/vendor-XyZ789.js">
<link rel="stylesheet" crossorigin href="/assets/index-AbC123.css">
</head><body><div id="raiz"></div></body></html>`;

describe('check-bundle: archivosIniciales', () => {
  it('R21.3 toma el script de módulo y los modulepreload, y deja fuera hojas de estilo', () => {
    expect(archivosIniciales(HTML_VITE)).toEqual([
      { ruta: 'assets/index-AbC123.js', origen: 'script' },
      { ruta: 'assets/vendor-XyZ789.js', origen: 'precarga' },
    ]);
  });

  it('R21.3 no depende del orden de los atributos ni de las comillas y quita parámetros de consulta', () => {
    const html = `<script src='./assets/a.js?v=1' crossorigin type=module></script>
      <link href="/assets/b.js#x" rel="modulepreload">`;
    expect(archivosIniciales(html).map((a) => a.ruta)).toEqual(['assets/a.js', 'assets/b.js']);
  });

  it('R21.3 ignora scripts que no son módulos, módulos en línea y recursos externos', () => {
    const html = `<script src="/assets/clasico.js"></script>
      <script type="module">console.log(1)</script>
      <script type="module" src="https://cdn.example.com/x.js"></script>
      <script type="module" src="//cdn.example.com/y.js"></script>
      <link rel="preload" href="/assets/z.js" as="script">`;
    expect(archivosIniciales(html)).toEqual([]);
  });

  it('R21.3 no repite un archivo que aparece como script y como precarga', () => {
    const html = `<script type="module" src="/assets/a.js"></script><link rel="modulepreload" href="/assets/a.js">`;
    expect(archivosIniciales(html)).toEqual([{ ruta: 'assets/a.js', origen: 'script' }]);
  });
});

describe('check-bundle: medirBundle', () => {
  let dist: string;
  beforeEach(async () => {
    dist = await mkdtemp(join(tmpdir(), 'pasate-bundle-'));
    await mkdir(join(dist, 'assets'));
  });
  afterEach(async () => {
    await rm(dist, { recursive: true, force: true });
  });

  async function escribir(html: string, archivos: Record<string, string>) {
    await writeFile(join(dist, 'index.html'), html);
    for (const [nombre, contenido] of Object.entries(archivos)) await writeFile(join(dist, 'assets', nombre), contenido);
  }

  it('R21.3 suma el gzip de cada archivo inicial y deja fuera los que no se cargan al inicio', async () => {
    const a = 'export const a = ' + JSON.stringify('x'.repeat(5000)) + ';';
    const b = Array.from({ length: 400 }, (_, i) => `export const v${i} = ${i * 7919};`).join('\n');
    await escribir(HTML_VITE, { 'index-AbC123.js': a, 'vendor-XyZ789.js': b, 'perezoso.js': 'export default 1;' });
    const r = await medirBundle(dist);
    expect(r.archivos.map((x) => x.ruta)).toEqual(['assets/index-AbC123.js', 'assets/vendor-XyZ789.js']);
    expect(r.totalBytes).toBe(Buffer.byteLength(a) + Buffer.byteLength(b));
    expect(r.totalGzip).toBe(gzipSync(a).length + gzipSync(b).length);
    expect(r.limite).toBe(200 * 1024);
    expect(LIMITE_BYTES_GZIP).toBe(204800);
    expect(r.ok).toBe(true);
  });

  it('R21.3 marca fallo si el gzip supera el límite y lo dice en el informe', async () => {
    // Bytes pseudoaleatorios (xorshift determinista): casi no se comprimen.
    let s = 123456789;
    const ruido = Buffer.alloc(4000);
    for (let i = 0; i < ruido.length; i++) {
      s ^= s << 13;
      s ^= s >>> 17;
      s ^= s << 5;
      ruido[i] = s & 0xff;
    }
    await escribir(HTML_VITE, { 'index-AbC123.js': ruido.toString('latin1'), 'vendor-XyZ789.js': '' });
    const r = await medirBundle(dist, 1024);
    expect(r.ok).toBe(false);
    expect(r.totalGzip).toBeGreaterThan(1024);
    const texto = formatearInforme(r);
    expect(texto).toContain('FALLA');
    expect(texto).toContain('assets/index-AbC123.js');
  });

  it('R21.3 el límite es inclusivo: justo en el límite es OK', async () => {
    await escribir(HTML_VITE, { 'index-AbC123.js': 'export const a = 1;', 'vendor-XyZ789.js': 'export const b = 2;' });
    const exacto = (await medirBundle(dist)).totalGzip;
    expect((await medirBundle(dist, exacto)).ok).toBe(true);
    expect((await medirBundle(dist, exacto - 1)).ok).toBe(false);
  });

  it('R21.3 falla con un mensaje claro si falta index.html, el archivo referenciado o no hay scripts', async () => {
    await expect(medirBundle(dist)).rejects.toThrow(/npm run build:web/);
    await escribir(HTML_VITE, { 'index-AbC123.js': 'export {};' });
    await expect(medirBundle(dist)).rejects.toThrow(/assets\/vendor-XyZ789\.js/);
    await escribir('<html><body></body></html>', {});
    await expect(medirBundle(dist)).rejects.toThrow(/ningún <script type="module">/);
  });
});
