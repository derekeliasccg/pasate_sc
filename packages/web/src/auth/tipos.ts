import type { Resultado } from '../api/http';

/**
 * Fallo temporal al leer la Sesion (red, descarga del módulo de identidad u otro error que no
 * significa "no hay sesión"). Quien lo recibe no envía la solicitud protegida, no borra los
 * tokens y ofrece reintentar: la sesión puede seguir siendo válida.
 */
export class ErrorSesionTemporal extends Error {
  override readonly name = 'ErrorSesionTemporal';
  constructor(options?: { cause?: unknown }) {
    super('No se pudo leer la sesión por un fallo temporal.', options);
  }
}

/**
 * Cliente de identidad de la web. Hay una implementación por adaptador: `local`
 * (Identidad_Local, `auth/local.ts`) y `cognito` (Amplify v6, `auth/cognito.ts`). El registro
 * llega en la tarea 11.1.
 */
export interface ClienteAuth {
  /** Inicia sesión y guarda el Token_Acceso. El error trae el mensaje genérico de credenciales. */
  iniciarSesion(correo: string, contrasena: string): Promise<Resultado<void>>;
  /** Revoca la sesión en el servidor (si se puede) y borra los tokens del navegador. Nunca lanza. */
  cerrarSesion(): Promise<void>;
  /**
   * Token_Acceso vigente, o `null` si no hay sesión. Lanza `ErrorSesionTemporal` si no se pudo
   * saber por un fallo temporal; en ese caso los tokens guardados se conservan.
   */
  obtenerTokenAcceso(): Promise<string | null>;
}
