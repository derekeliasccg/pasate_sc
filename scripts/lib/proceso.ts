// Ejecución de `npm` desde los scripts, sin shell cuando es posible.
// Bajo `npm run`, `npm_execpath` apunta a `npm-cli.js`: se ejecuta con el mismo Node y sin
// shell, así ningún argumento se interpreta. Fuera de npm se usa `npm` con shell solo en Windows
// (`npm.cmd`), y los argumentos se validan antes.
import { spawn } from 'node:child_process';

const ARGUMENTO_SEGURO = /^[A-Za-z0-9=._:/@+-]+$/;

export function ejecutarNpm(args: readonly string[], cwd: string, env: NodeJS.ProcessEnv = process.env): Promise<void> {
  const npmCli = env.npm_execpath;
  const usarCli = typeof npmCli === 'string' && /npm-cli\.[cm]?js$/.test(npmCli);
  if (!usarCli) {
    const inseguro = args.find((a) => !ARGUMENTO_SEGURO.test(a));
    if (inseguro !== undefined) throw new Error('Argumento no permitido para npm.');
  }
  const [comando, lista] = usarCli ? [process.execPath, [npmCli, ...args]] : ['npm', [...args]];
  return new Promise((resolve, reject) => {
    const hijo = spawn(comando, lista, {
      cwd,
      env,
      stdio: 'inherit',
      shell: !usarCli && process.platform === 'win32',
    });
    hijo.once('error', reject);
    hijo.once('exit', (codigo, senal) => {
      if (codigo === 0) resolve();
      else reject(new Error(`npm ${args.slice(0, 3).join(' ')} terminó con ${senal ?? `código ${codigo}`}.`));
    });
  });
}
