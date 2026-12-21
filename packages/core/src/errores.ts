import * as z from 'zod';
import type { CampoError, RespuestaError } from './tipos';
import { aErroresDeCampo } from './validacion';

const RE_CODIGO = /^[A-Z][A-Z0-9_]*$/;

export const MENSAJE_ERROR_INTERNO = 'Ocurrió un error inesperado. Intenta de nuevo en unos minutos.';
export const MENSAJE_VALIDACION = 'Revisa los campos marcados.';

/** Error previsto de la Pasate_API, con código estable, estado HTTP y, si aplica, errores por campo. */
export class ErrorPasate extends Error {
  readonly codigo: string;
  readonly estado: number;
  readonly campos?: CampoError[];

  constructor(codigo: string, estado: number, mensaje: string, campos?: CampoError[]) {
    super(mensaje);
    this.name = 'ErrorPasate';
    this.codigo = codigo;
    this.estado = estado;
    if (campos !== undefined) this.campos = campos;
  }
}

/** Error 400 `VALIDACION` con la lista de campos inválidos (Req. 6.17, 20.2). */
export function errorDeValidacion(campos: CampoError[]): ErrorPasate {
  return new ErrorPasate('VALIDACION', 400, MENSAJE_VALIDACION, campos);
}

function errorInterno(idSolicitud: string): { estado: number; cuerpo: RespuestaError } {
  return { estado: 500, cuerpo: { codigo: 'ERROR_INTERNO', mensaje: MENSAJE_ERROR_INTERNO, idSolicitud } };
}

/**
 * Traduce cualquier error a una Respuesta_Error (Req. 20.1, 20.2, 20.4):
 * - ErrorPasate → su estado y código.
 * - ZodError → 400 `VALIDACION` con `campos`.
 * - Cualquier otra cosa → 500 `ERROR_INTERNO`, sin el mensaje ni la traza originales.
 */
export function aRespuestaError(e: unknown, idSolicitud: string): { estado: number; cuerpo: RespuestaError } {
  if (e instanceof ErrorPasate) {
    const estadoValido = Number.isInteger(e.estado) && e.estado >= 400 && e.estado <= 599;
    if (!estadoValido || !RE_CODIGO.test(e.codigo) || e.message.trim() === '') return errorInterno(idSolicitud);
    const cuerpo: RespuestaError = { codigo: e.codigo, mensaje: e.message, idSolicitud };
    if (e.campos !== undefined) cuerpo.campos = e.campos;
    return { estado: e.estado, cuerpo };
  }
  if (e instanceof z.core.$ZodError) {
    return {
      estado: 400,
      cuerpo: { codigo: 'VALIDACION', mensaje: MENSAJE_VALIDACION, idSolicitud, campos: aErroresDeCampo(e) },
    };
  }
  return errorInterno(idSolicitud);
}
