// Límites de contraseña compartidos por la Identidad_Local (login) y los scripts de seed.
// La política mínima es la del User Pool (Req. 2.7). El máximo coincide con el límite de
// entrada de Cognito para que una contraseña demo válida sirva en local y en AWS.

/** Longitud mínima de una contraseña (Req. 2.7). */
export const LONGITUD_MIN_CONTRASENA = 10;

/** Longitud máxima de una contraseña aceptada al iniciar sesión. */
export const LONGITUD_MAX_CONTRASENA = 256;
