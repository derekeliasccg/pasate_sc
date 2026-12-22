// Utilidades de línea de comandos para seed y reset. Nunca imprimen la contraseña.
import { LONGITUD_MAX_CONTRASENA, LONGITUD_MIN_CONTRASENA } from '@pasate/core';

export type Destino = 'local' | 'aws';

/** Lee `--destino local|aws` (o `--destino=local`). Lanza con un mensaje claro si falta o no es válido. */
export function leerDestino(argv: readonly string[]): Destino {
  let valor: string | undefined;
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i] ?? '';
    if (arg === '--destino') valor = argv[i + 1];
    else if (arg.startsWith('--destino=')) valor = arg.slice('--destino='.length);
  }
  if (valor === 'local' || valor === 'aws') return valor;
  throw new Error('Indica el destino con --destino local o --destino aws.');
}

/**
 * Espacios en blanco (Unicode, en cualquier posición), caracteres de control (C0, DEL y C1, que
 * incluye U+0085) y sustitutos sueltos, que no forman un carácter UTF-8 válido.
 */
const CARACTERES_NO_ADMITIDOS = /[\s\u0000-\u001f\u007f-\u009f]|\p{Cs}/u;

/**
 * Comprueba, sin llamar a ningún servicio, que la contraseña demo la aceptan tanto Cognito como la
 * Identidad_Local, para que seed y reset la rechacen antes de escribir o borrar nada:
 * - política del User Pool (Req. 2.7): al menos 10 caracteres, una minúscula y un número;
 * - máximo de 256 caracteres (límite de `AdminSetUserPassword` y del login local);
 * - ningún espacio en blanco ni carácter de control. `AdminSetUserPassword` exige el patrón
 *   `^[\S]+.*[\S]+$` (sin espacios al principio ni al final) y la revisión de Codex 9.7 pide
 *   rechazar también los interiores: se descartan todos, para no depender de cómo interpreta
 *   Cognito cada tipo de espacio Unicode.
 * Devuelve el valor o lanza con un mensaje que nunca incluye la contraseña.
 */
export function validarContrasenaDemo(valor: string): string {
  if (/^<.*>$/.test(valor.trim())) {
    throw new Error('PASATE_DEMO_PASSWORD todavía tiene el marcador de .env.example; reemplázalo por una contraseña de demo.');
  }
  if (CARACTERES_NO_ADMITIDOS.test(valor)) {
    throw new Error(
      'PASATE_DEMO_PASSWORD no puede tener espacios en blanco (tampoco al principio o al final) ni caracteres de control: Cognito no la aceptaría.',
    );
  }
  if (valor.length < LONGITUD_MIN_CONTRASENA || !/[a-z]/.test(valor) || !/\d/.test(valor)) {
    throw new Error(
      `PASATE_DEMO_PASSWORD debe tener al menos ${LONGITUD_MIN_CONTRASENA} caracteres, una letra minúscula y un número.`,
    );
  }
  if (valor.length > LONGITUD_MAX_CONTRASENA) {
    throw new Error(
      `PASATE_DEMO_PASSWORD no puede superar ${LONGITUD_MAX_CONTRASENA} caracteres: el inicio de sesión no la aceptaría.`,
    );
  }
  return valor;
}

/**
 * Contraseña de las Cuentas_Demo desde `PASATE_DEMO_PASSWORD` (Req. 4.4), validada con
 * `validarContrasenaDemo` para que la misma contraseña sirva en local y en AWS.
 */
export function leerContrasenaDemo(env: NodeJS.ProcessEnv = process.env): string {
  // Sin recortar: un espacio inicial o final en el `.env` se rechaza en lugar de quitarse en silencio.
  const valor = env.PASATE_DEMO_PASSWORD;
  if (valor === undefined || valor.trim() === '') {
    throw new Error(
      'Falta la variable PASATE_DEMO_PASSWORD con la contraseña de las cuentas demo. ' +
        'Defínela en el entorno o en un archivo .env local (ver .env.example) y vuelve a ejecutar el comando.',
    );
  }
  return validarContrasenaDemo(valor);
}

/** Ejecuta `main` y termina con código 1 y solo el mensaje (sin traza) si falla. */
export function ejecutar(main: () => Promise<void>): void {
  main().catch((e: unknown) => {
    console.error(e instanceof Error ? e.message : String(e));
    process.exit(1);
  });
}
