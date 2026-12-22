// Comprueba que el JavaScript inicial de la Pasate_Web pese 200 KB o menos con gzip (Req. 21.3).
// Uso: npm run check:bundle   (después de `npm run build:web`)
// Opcional: `--dist <carpeta>` para medir otra carpeta de build. Sale con código 1 si supera el límite.
import { join } from 'node:path';
import { formatearInforme, medirBundle } from './lib/bundle';
import { ejecutar } from './lib/cli';
import { RAIZ_REPO } from './lib/salidas';

/** Lee `--dist <ruta>` o `--dist=<ruta>`; sin él, `packages/web/dist`. */
function leerDist(argv: readonly string[]): string {
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i] ?? '';
    if (arg === '--dist' && argv[i + 1]) return argv[i + 1] as string;
    if (arg.startsWith('--dist=')) return arg.slice('--dist='.length);
  }
  return join(RAIZ_REPO, 'packages', 'web', 'dist');
}

ejecutar(async () => {
  const informe = await medirBundle(leerDist(process.argv.slice(2)));
  console.log(formatearInforme(informe));
  if (!informe.ok) process.exit(1);
});
