import type { Context } from 'hono';

/**
 * Obtiene el `sub` del Token_Acceso de la solicitud, o `null` si no hay un token válido y
 * vigente. Es la única fuente del identificador de la Cuenta: Universidad, Rol y Club se
 * leen después del Registro_Cuenta (Req. 1.5).
 */
export type ResolutorIdentidad = (c: Context) => Promise<string | null>;
