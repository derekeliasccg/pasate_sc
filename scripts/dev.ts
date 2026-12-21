// Arranca el Entorno_Local: la Pasate_API (:3001) y, si existe, el servidor de Vite (:5173).
// Uso: npm run dev   (requiere `npm run local:db` y `npm run seed:local`)
// La web se arranca solo si `packages/web` define el script `dev` (Vite en :5173, con proxy /api).
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const raiz = join(dirname(fileURLToPath(import.meta.url)), '..');
const enWindows = process.platform === 'win32';

function tieneScriptDev(workspace: string): boolean {
  try {
    const pkg = JSON.parse(readFileSync(join(raiz, workspace, 'package.json'), 'utf8')) as { scripts?: Record<string, string> };
    return typeof pkg.scripts?.dev === 'string';
  } catch {
    return false;
  }
}

const hijos: ChildProcess[] = [];

function lanzar(nombre: string, workspace: string): void {
  // En Windows, npm es un .cmd y necesita una shell: se pasa un comando fijo, sin datos externos.
  const hijo = enWindows
    ? spawn(`npm run dev -w ${workspace}`, { cwd: raiz, stdio: 'inherit', shell: true })
    : spawn('npm', ['run', 'dev', '-w', workspace], { cwd: raiz, stdio: 'inherit' });
  hijo.on('exit', (codigo) => {
    console.log(`[dev] ${nombre} terminó (código ${codigo ?? 'señal'}).`);
    detener(codigo ?? 1);
  });
  hijos.push(hijo);
}

let deteniendo = false;
function detener(codigo: number): void {
  if (deteniendo) return;
  deteniendo = true;
  for (const hijo of hijos) {
    if (hijo.exitCode !== null || hijo.pid === undefined) continue;
    // En Windows hay que cerrar el árbol de procesos de la shell.
    if (enWindows) spawnSync('taskkill', ['/pid', String(hijo.pid), '/T', '/F'], { stdio: 'ignore' });
    else hijo.kill('SIGTERM');
  }
  process.exit(codigo);
}

process.on('SIGINT', () => detener(0));
process.on('SIGTERM', () => detener(0));

lanzar('API', 'packages/api');
if (tieneScriptDev('packages/web')) lanzar('Web', 'packages/web');
else console.log('[dev] packages/web todavía no tiene script dev (tarea 1.6); solo se arranca la API.');
