import type { Resultado } from '../api/http';

/**
 * Cliente de identidad de la web. Hay una implementación por adaptador: `local`
 * (Identidad_Local, esta tarea) y `cognito` (tarea 9.6). El registro llega en la tarea 11.1.
 */
export interface ClienteAuth {
  /** Inicia sesión y guarda el Token_Acceso. El error trae el mensaje genérico de credenciales. */
  iniciarSesion(correo: string, contrasena: string): Promise<Resultado<void>>;
  /** Revoca la sesión en el servidor (si se puede) y borra los tokens del navegador. Nunca lanza. */
  cerrarSesion(): Promise<void>;
  /** Token_Acceso vigente, o `null` si no hay sesión. */
  obtenerTokenAcceso(): Promise<string | null>;
}
