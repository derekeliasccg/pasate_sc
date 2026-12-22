import type { ConfigWeb } from '../config';
import { crearClienteCognito } from './cognito';
import { crearClienteAuthLocal } from './local';
import type { ClienteAuth } from './tipos';

export type { ClienteAuth } from './tipos';

/**
 * Elige el adaptador de identidad según `VITE_MODO_IDENTIDAD`. En modo `cognito`, Amplify se
 * descarga de forma perezosa en el primer uso (ver `auth/cognito.ts`).
 */
export function crearClienteAuth(config: ConfigWeb): ClienteAuth {
  if (config.modoIdentidad === 'cognito') return crearClienteCognito(config.cognito);
  return crearClienteAuthLocal({ baseUrl: config.apiUrl });
}
