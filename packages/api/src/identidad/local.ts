// Identidad_Local: emula el inicio y cierre de sesión del Servicio_Identidad en el Entorno_Local.
// - Contraseñas verificadas contra el hash `scrypt` del seed (nunca se guardan en claro).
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
  CODIGO_CREDENCIALES_INVALIDAS,
  errorDeValidacion,
  ErrorPasate,
  LONGITUD_MAX_CONTRASENA,
  MENSAJE_CREDENCIALES_INVALIDAS,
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
}

export interface IdentidadLocal {
  /** Resolutor del `sub` a partir del Bearer token local. */
  resolver: ResolutorIdentidad;
  /** Rutas públicas `/login` y `/logout`, para montar en `/local/auth`. */
  rutas: Hono;
}

interface ClaimsLocales {
  sub: string;
  jti: string;
  iat: number;
  exp: number;
  token_use: 'access';
}

const segundos = (d: Date) => Math.floor(d.getTime() / 1000);

/** Crea la Identidad_Local. Aplica la guardia de entorno antes de crear la clave. */
export function crearIdentidadLocal({ credenciales, reloj, env = process.env }: OpcionesIdentidadLocal): IdentidadLocal {
  verificarEntornoLocal(env);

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

  const rutas = new Hono();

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

    const iat = segundos(reloj());
    const exp = iat + DURACION_TOKEN_SEGUNDOS;
    const token = await sign(
      { sub: cred.sub, jti: randomUUID(), iat, exp, iss: EMISOR, aud: AUDIENCIA, token_use: 'access' },
      clave,
      'HS256',
    );
    return c.json({ token, expiraEn: new Date(exp * 1000).toISOString() }, 200);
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
