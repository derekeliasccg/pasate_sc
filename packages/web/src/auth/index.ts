import { crearClienteAuthLocal } from './local';
import type { ClienteAuth } from './tipos';

export type { ClienteAuth } from './tipos';

/** Elige el adaptador de identidad según `VITE_MODO_IDENTIDAD`. */
export function crearClienteAuth(modo: string, baseUrl: string): ClienteAuth {
  if (modo === 'local') return crearClienteAuthLocal({ baseUrl });
  if (modo === 'cognito') throw new Error('El modo de identidad "cognito" no está implementado todavía (tarea 9.6).');
  throw new Error(`Modo de identidad no válido: "${modo}". Usa "local" o "cognito".`);
}
