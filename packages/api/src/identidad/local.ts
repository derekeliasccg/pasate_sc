// Identidad_Local: emula el registro, el inicio y el cierre de sesión del Servicio_Identidad en el
// Entorno_Local.
// - Registro de estudiantes con las mismas reglas que los disparadores de Cognito (Req. 17.3).
// - Contraseñas verificadas contra el hash `scrypt` del seed o del registro (nunca se guardan en claro).
// - Tokens JWT HS256 firmados con una clave aleatoria generada al crear la instancia; la
//   clave vive solo en memoria del proceso y nunca se escribe en disco.
// - Solo arranca con PASATE_ENTORNO=local y nunca dentro de AWS Lambda (Req. 17.6).
// El handler de Lambda no debe importar este módulo.
import { randomBytes, randomUUID } from 'node:crypto';
import { Hono, type Context } from 'hono';
import { sign, verify } from 'hono/jwt';
import * as z from 'zod';
import {
  aErroresDeCampo,
  CODIGO_CORREO_EXISTENTE,
  CODIGO_CREDENCIALES_INVALIDAS,
  errorDeValidacion,
  ErrorPasate,
  interpretarTopeRegistros,
  LONGITUD_MAX_CONTRASENA,
  MENSAJE_CORREO_EXISTENTE,
  MENSAJE_CREDENCIALES_INVALIDAS,
  MENSAJE_TOPE_REGISTROS,
  normalizarCorreo,
  registroDesdeAutoRegistro,
  validarCorreoAutoRegistro,
  validarRegistro,
} from '@pasate/core';
import { leerJson, tokenBearer } from '../http';
import type { RepositorioCredLocal } from '../repositorio/tipos';
import { hashearContrasena, verificarContrasena, type HashLocal } from './hashLocal';
import type { ResolutorIdentidad } from './tipos';

/** Validez del Token_Acceso local, igual que en Cognito (Req. 1.1). */
export const DURACION_TOKEN_SEGUNDOS = 60 * 60;
const EMISOR = 'pasate-identidad-local';
const AUDIENCIA = 'pasate-web';

export const CODIGO_CREDENCIALES = CODIGO_CREDENCIALES_INVALIDAS;
/** Mismo mensaje exista o no la Cuenta (Req. 1.2); la web con Cognito usa el mismo (core). */
export const MENSAJE_CREDENCIALES = MENSAJE_CREDENCIALES_INVALIDAS;

/**
 * Guardia de arranque (Req. 17.6). Lanza si se intenta activar la Identidad_Local fuera del
 * Entorno_Local: dentro de AWS Lambda, con PASATE_ENTORNO distinto de `local` o con
 * PASATE_IDENTIDAD configurada con otro adaptador.
 */
export function verificarEntornoLocal(env: NodeJS.ProcessEnv): void {
  if (env.AWS_LAMBDA_FUNCTION_NAME) {
    throw new Error('La Identidad_Local no puede arrancar dentro de AWS Lambda.');
  }
  if (env.PASATE_ENTORNO !== 'local') {
    throw new Error('La Identidad_Local solo puede arrancar con PASATE_ENTORNO=local.');
  }
  const identidad = env.PASATE_IDENTIDAD;
  if (identidad !== undefined && identidad !== 'local') {
    throw new Error(`La Identidad_Local requiere PASATE_IDENTIDAD=local (valor actual: ${identidad}).`);
  }
}

const EsquemaLogin = z
  .object({
    correo: z.string({ error: 'Ingresa tu correo.' }).trim().min(3, 'Ingresa tu correo.').max(254, 'Correo demasiado largo.'),
    contrasena: z
      .string({ error: 'Ingresa tu contraseña.' })
      .min(1, 'Ingresa tu contraseña.')
      .max(LONGITUD_MAX_CONTRASENA, 'Contraseña demasiado larga.'),
  })
  .strip();

export interface OpcionesIdentidadLocal {
  credenciales: RepositorioCredLocal;
  reloj: () => Date;
  env?: NodeJS.ProcessEnv;
  /** Tope_Registros. Por defecto, `PASATE_TOPE_REGISTROS` de `env` (300 si falta), como el disparador. */
  topeRegistros?: number;
}

export interface IdentidadLocal {
  /** Resolutor del `sub` a partir del Bearer token local. */
  resolver: ResolutorIdentidad;
  /** Rutas públicas `/registro`, `/login` y `/logout`, para montar en `/local/auth`. */
  rutas: Hono;
}

/**
 * Estado HTTP de `TOPE_REGISTROS` en la Identidad_Local: 409, porque la solicitud es válida pero
 * choca con el estado actual de la demo (cupo de cuentas agotado), como los cupos agotados de una
 * Reserva. En AWS el rechazo lo da Cognito (`UserLambdaValidationException`) y la web lo muestra igual.
 */
export const ESTADO_TOPE_REGISTROS = 409;

interface ClaimsLocales {
  sub: string;
  jti: string;
  iat: number;
  exp: number;
  token_use: 'access';
}

const segundos = (d: Date) => Math.floor(d.getTime() / 1000);

/** Crea la Identidad_Local. Aplica la guardia de entorno antes de crear la clave. */
export function crearIdentidadLocal({
  credenciales,
  reloj,
  env = process.env,
  topeRegistros,
}: OpcionesIdentidadLocal): IdentidadLocal {
  verificarEntornoLocal(env);
  const tope = topeRegistros ?? interpretarTopeRegistros(env.PASATE_TOPE_REGISTROS);

  const clave = randomBytes(32).toString('hex');
  /** `jti` revocados por logout → `exp`; se purgan al vencer. */
  const revocados = new Map<string, number>();
  /** Hash de referencia para igualar el tiempo de respuesta cuando la Cuenta no existe. */
  let hashFicticio: Promise<HashLocal> | undefined;

  async function verificarToken(token: string): Promise<ClaimsLocales | null> {
    try {
      // `exp`, `nbf` e `iat` se comprueban con el reloj inyectado, no con el del sistema.
      const p = await verify(token, clave, { alg: 'HS256', iss: EMISOR, aud: AUDIENCIA, exp: false, nbf: false, iat: false });
      const ahora = segundos(reloj());
      if (typeof p.sub !== 'string' || p.sub === '') return null;
      if (typeof p.jti !== 'string' || typeof p.exp !== 'number' || typeof p.iat !== 'number') return null;
      if (p.token_use !== 'access') return null;
      if (p.exp <= ahora || p.iat > ahora + 60) return null;
      if (revocados.has(p.jti)) return null;
      return { sub: p.sub, jti: p.jti, iat: p.iat, exp: p.exp, token_use: 'access' };
    } catch {
      return null;
    }
  }

  function purgarRevocados(): void {
    const ahora = segundos(reloj());
    for (const [jti, exp] of revocados) if (exp <= ahora) revocados.delete(jti);
  }

  const resolver: ResolutorIdentidad = async (c: Context) => {
    const token = tokenBearer(c);
    if (!token) return null;
    return (await verificarToken(token))?.sub ?? null;
  };

  /** Token_Acceso local de 60 minutos para `sub`. */
  async function emitirToken(sub: string): Promise<{ token: string; expiraEn: string }> {
    const iat = segundos(reloj());
    const exp = iat + DURACION_TOKEN_SEGUNDOS;
    const token = await sign({ sub, jti: randomUUID(), iat, exp, iss: EMISOR, aud: AUDIENCIA, token_use: 'access' }, clave, 'HS256');
    return { token, expiraEn: new Date(exp * 1000).toISOString() };
  }

  const rutas = new Hono();

  // Registro de estudiantes (Req. 2.1–2.13, 17.3), con las mismas reglas que los disparadores:
  // 1. `EsquemaRegistro` (400 VALIDACION; descarta `universidad`, `rol` y cualquier otra clave).
  // 2. `validarCorreoAutoRegistro`: 400 DOMINIO_NO_PERMITIDO o CORREO_RESERVADO en el campo correo.
  // 3. Correo con credencial: 409 CORREO_EXISTENTE sin modificar la Cuenta ni consumir plaza.
  // 4. Plaza del Tope_Registros con la escritura atómica del pre-registro: 409 TOPE_REGISTROS.
  // 5. Credencial y Registro_Cuenta (`registroDesdeAutoRegistro`, Rol ESTUDIANTE) en una sola
  //    escritura condicional. Si otro registro del mismo correo ganó la carrera entre 3 y 5, la
  //    respuesta es CORREO_EXISTENTE y esa plaza queda consumida, igual que en Cognito.
  // Responde 201 con el Token_Acceso: el registro inicia la Sesion (Req. 2.12).
  rutas.post('/registro', async (c) => {
    const validado = validarRegistro(await leerJson(c));
    if (!validado.ok) throw errorDeValidacion(validado.campos);
    const datos = validado.datos;

    const correoValido = validarCorreoAutoRegistro(datos.correo);
    if (!correoValido.ok) {
      throw new ErrorPasate(correoValido.codigo, 400, correoValido.mensaje, [{ campo: 'correo', mensaje: correoValido.mensaje }]);
    }
    const errorCorreoExistente = () =>
      new ErrorPasate(CODIGO_CORREO_EXISTENTE, 409, MENSAJE_CORREO_EXISTENTE, [{ campo: 'correo', mensaje: MENSAJE_CORREO_EXISTENTE }]);
    const correo = normalizarCorreo(datos.correo);
    if (await credenciales.obtenerCredLocal(correo)) throw errorCorreoExistente();

    const sub = randomUUID();
    const { hash, sal } = await hashearContrasena(datos.contrasena);
    if (!(await credenciales.reservarPlazaRegistro(tope))) {
      throw new ErrorPasate('TOPE_REGISTROS', ESTADO_TOPE_REGISTROS, MENSAJE_TOPE_REGISTROS);
    }
    const registro = {
      ...registroDesdeAutoRegistro(sub, correo, datos.nombre, datos.apellido),
      carrera: datos.carrera,
      semestre: datos.semestre,
    };
    if ((await credenciales.registrarCuentaLocal(correo, { sub, hash, sal }, registro)) === 'CORREO_EXISTENTE') {
      throw errorCorreoExistente();
    }
    return c.json(await emitirToken(sub), 201);
  });

  rutas.post('/login', async (c) => {
    const r = EsquemaLogin.safeParse(await leerJson(c));
    if (!r.success) throw errorDeValidacion(aErroresDeCampo(r.error));

    const cred = await credenciales.obtenerCredLocal(r.data.correo);
    let valida: boolean;
    if (cred) {
      valida = await verificarContrasena(r.data.contrasena, cred);
    } else {
      // Se calcula un scrypt igualmente para que el tiempo no revele si la Cuenta existe.
      hashFicticio ??= hashearContrasena(randomUUID());
      await verificarContrasena(r.data.contrasena, await hashFicticio);
      valida = false;
    }
    if (!cred || !valida) throw new ErrorPasate(CODIGO_CREDENCIALES, 401, MENSAJE_CREDENCIALES);

    return c.json(await emitirToken(cred.sub), 200);
  });

  // Cierra la sesión revocando el token en el servidor. Idempotente: responde 204 siempre.
  rutas.post('/logout', async (c) => {
    const token = tokenBearer(c);
    const claims = token ? await verificarToken(token) : null;
    purgarRevocados();
    if (claims) revocados.set(claims.jti, claims.exp);
    return c.body(null, 204);
  });

  return { resolver, rutas };
}
