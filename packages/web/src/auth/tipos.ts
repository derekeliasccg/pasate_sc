import type { DatosRegistro } from '@pasate/core';
import type { Resultado } from '../api/http';

/** Resultado de un registro correcto: la Sesion ya quedó iniciada. */
export interface RegistroCompletado {
  /**
   * `true` si la carrera y el semestre ya quedaron en el Perfil_Usuario (Identidad_Local, que los
   * recibe en el registro). `false` con Cognito: la web debe guardarlos con `PUT /yo/perfil`.
   */
  perfilIncluido: boolean;
}

/** Código del error de un registro que creó la Cuenta pero no pudo iniciar la Sesion. */
export const CODIGO_CUENTA_CREADA_SIN_SESION = 'CUENTA_CREADA_SIN_SESION';
export const MENSAJE_CUENTA_CREADA_SIN_SESION = 'Tu cuenta quedó creada, pero no pudimos iniciar tu sesión. Ingresa con tu correo y contraseña.';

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
 * (Identidad_Local, `auth/local.ts`) y `cognito` (Amplify v6, `auth/cognito.ts`).
 */
export interface ClienteAuth {
  /**
   * Registra un Estudiante y, si se crea la Cuenta, inicia la Sesion (Req. 2.12). Los rechazos
   * llegan como Respuesta_Error con los códigos de la Identidad_Local, también con Cognito:
   * `DOMINIO_NO_PERMITIDO`, `CORREO_RESERVADO`, `CORREO_EXISTENTE` y `VALIDACION` con `campos`;
   * `TOPE_REGISTROS` y `CUENTA_CREADA_SIN_SESION` sin campos; `SIN_CONEXION` ante otros fallos.
   */
  registrar(datos: DatosRegistro): Promise<Resultado<RegistroCompletado>>;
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
