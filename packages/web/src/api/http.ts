// Interpretación de respuestas HTTP de la Pasate_API (y de la Identidad_Local).
// Todo error de la API es una Respuesta_Error `{ codigo, mensaje, idSolicitud, campos? }` (Req. 20);
// la web lo recibe como `{ ok: false, error }` y nunca lanza por un error HTTP.
import type { CampoError, RespuestaError } from '@pasate/core';

/** Respuesta_Error más el estado HTTP (0 si no hubo respuesta). */
export interface ErrorCliente extends RespuestaError {
  estado: number;
}

export type Resultado<T> = { ok: true; datos: T } | { ok: false; error: ErrorCliente };

export type FuncionFetch = (entrada: string, init?: RequestInit) => Promise<Response>;

export const CABECERA_ID_SOLICITUD = 'x-id-solicitud';

export const MENSAJE_SIN_CONEXION = 'No pudimos conectar con Pásate. Revisa tu conexión e intenta de nuevo.';
export const MENSAJE_INESPERADO = 'Ocurrió un error inesperado. Intenta de nuevo en unos minutos.';
export const MENSAJE_NO_AUTENTICADO = 'Tu sesión terminó. Inicia sesión de nuevo.';

function esCampoError(v: unknown): v is CampoError {
  if (typeof v !== 'object' || v === null) return false;
  const o = v as Record<string, unknown>;
  return typeof o.campo === 'string' && typeof o.mensaje === 'string';
}

/** Comprueba que un cuerpo tiene la forma de Respuesta_Error. */
export function esRespuestaError(v: unknown): v is RespuestaError {
  if (typeof v !== 'object' || v === null) return false;
  const o = v as Record<string, unknown>;
  if (typeof o.codigo !== 'string' || o.codigo === '') return false;
  if (typeof o.mensaje !== 'string' || o.mensaje === '') return false;
  if (typeof o.idSolicitud !== 'string') return false;
  return o.campos === undefined || (Array.isArray(o.campos) && o.campos.every(esCampoError));
}

/** Error para cuando no hubo respuesta del servidor. */
export function errorSinConexion(): ErrorCliente {
  return { codigo: 'SIN_CONEXION', mensaje: MENSAJE_SIN_CONEXION, idSolicitud: '', estado: 0 };
}

/**
 * Convierte una respuesta en `Resultado`. Los cuerpos de error que no son Respuesta_Error
 * (por ejemplo, el 401 del autorizador de API Gateway) se normalizan con un código estable.
 */
export async function interpretarRespuesta<T>(res: Response): Promise<Resultado<T>> {
  let cuerpo: unknown = undefined;
  const texto = await res.text().catch(() => '');
  if (texto !== '') {
    try {
      cuerpo = JSON.parse(texto);
    } catch {
      cuerpo = undefined;
    }
  }

  if (res.ok) {
    if (res.status === 204 || texto === '') return { ok: true, datos: undefined as T };
    if (cuerpo === undefined) {
      return { ok: false, error: { codigo: 'RESPUESTA_INVALIDA', mensaje: MENSAJE_INESPERADO, idSolicitud: '', estado: res.status } };
    }
    return { ok: true, datos: cuerpo as T };
  }

  if (esRespuestaError(cuerpo)) {
    const error: ErrorCliente = { codigo: cuerpo.codigo, mensaje: cuerpo.mensaje, idSolicitud: cuerpo.idSolicitud, estado: res.status };
    if (cuerpo.campos !== undefined) error.campos = cuerpo.campos;
    return { ok: false, error };
  }
  const idSolicitud = res.headers.get(CABECERA_ID_SOLICITUD) ?? '';
  if (res.status === 401) {
    return { ok: false, error: { codigo: 'NO_AUTENTICADO', mensaje: MENSAJE_NO_AUTENTICADO, idSolicitud, estado: 401 } };
  }
  return { ok: false, error: { codigo: 'ERROR_INESPERADO', mensaje: MENSAJE_INESPERADO, idSolicitud, estado: res.status } };
}

/** `fetch` que nunca lanza: los fallos de red se convierten en `SIN_CONEXION`. */
export async function pedirJson<T>(fetchFn: FuncionFetch, url: string, init: RequestInit): Promise<Resultado<T>> {
  let res: Response;
  try {
    res = await fetchFn(url, init);
  } catch {
    return { ok: false, error: errorSinConexion() };
  }
  return interpretarRespuesta<T>(res);
}

/** `fetch` global enlazado (llamarlo suelto rompe en algunos navegadores). */
export const fetchGlobal: FuncionFetch = (entrada, init) => globalThis.fetch(entrada, init);
