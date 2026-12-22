// Adaptador de identidad en AWS: lee los claims que el autorizador JWT de API Gateway HTTP API
// deja en el evento de Lambda (payload v2, `requestContext.authorizer.jwt.claims`).
//
// El autorizador JWT es la primera barrera: valida la firma, el emisor, la audiencia y la
// expiración del Token_Acceso antes de invocar la Lambda (Req. 1.4, 16.4). Este adaptador es una
// defensa adicional: exige `token_use = access` (un Token_ID no sirve) y que `client_id` sea el
// cliente de aplicación configurado. Nunca lee la cabecera `Authorization` ni otras cabeceras, y
// de los claims solo usa `sub`: Universidad, Rol y Club salen del Registro_Cuenta (Req. 1.5, 1.6).
//
// No importa la Identidad_Local ni el servidor Node: el handler de Lambda solo depende de este módulo.
import type { Context } from 'hono';
import type { ResolutorIdentidad } from './tipos';

export interface OpcionesIdentidadApiGateway {
  /** Id del cliente de aplicación del User Pool (`PASATE_CLIENTE_ID`). */
  clienteId: string;
}

type Claims = Readonly<Record<string, unknown>>;

/** Estructura mínima del evento v2 que se lee; todo lo demás se ignora. */
interface EntornoLambdaParcial {
  event?: { requestContext?: { authorizer?: { jwt?: { claims?: unknown } | null } | null } | null } | null;
}

/** Claims del autorizador JWT en `c.env.event` (lo pone `@hono/aws-lambda`), o `null`. */
export function claimsDelAutorizador(c: Context): Claims | null {
  const env = c.env as EntornoLambdaParcial | undefined;
  const claims = env?.event?.requestContext?.authorizer?.jwt?.claims;
  if (claims === null || typeof claims !== 'object' || Array.isArray(claims)) return null;
  return claims as Claims;
}

/**
 * Devuelve el `sub` si los claims son de un Token_Acceso (`token_use = access`) emitido para
 * `clienteId`; en cualquier otro caso, `null` (→ 401 NO_AUTENTICADO).
 */
export function subDesdeClaims(claims: Claims | null, clienteId: string): string | null {
  if (!claims) return null;
  if (claims.token_use !== 'access') return null;
  if (claims.client_id !== clienteId) return null;
  const sub = claims.sub;
  return typeof sub === 'string' && sub.length > 0 ? sub : null;
}

export function crearIdentidadApiGateway({ clienteId }: OpcionesIdentidadApiGateway): ResolutorIdentidad {
  const id = clienteId.trim();
  if (!id) throw new Error('La identidad de API Gateway necesita el id del cliente de aplicación (PASATE_CLIENTE_ID).');
  return async (c) => subDesdeClaims(claimsDelAutorizador(c), id);
}
