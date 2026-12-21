// Autorización por rol y por origen. El Rol sale siempre del Registro_Cuenta cargado por el
// middleware de autenticación a partir del `sub` del token (Req. 1.5), nunca de la solicitud (Req. 1.6).
import type { Context, MiddlewareHandler } from 'hono';
import { ErrorPasate, type RegistroCuenta, type Rol } from '@pasate/core';
import type { Entorno } from './contexto';

const MENSAJE_ROL: Readonly<Record<Rol, string>> = {
  ESTUDIANTE: 'Esta acción es solo para estudiantes.',
  ORGANIZADOR: 'Esta acción es solo para organizadores.',
};

/**
 * Devuelve el Registro_Cuenta de la Sesion si su Rol es `rol`; si no, lanza 403 `PROHIBIDO`.
 * Para las rutas exclusivas de organizador o de estudiante. La reserva no la usa: un organizador
 * recibe el Motivo_Restriccion NO_ES_ESTUDIANTE del Modulo_Reglas (Req. 8.2).
 */
export function exigirRol(c: Context<Entorno>, rol: Rol, mensaje: string = MENSAJE_ROL[rol]): RegistroCuenta {
  const cuenta = c.var.cuenta;
  if (cuenta.rol !== rol) throw new ErrorPasate('PROHIBIDO', 403, mensaje);
  return cuenta;
}

/** Métodos que no modifican datos; se atienden con cualquier `Origin`. */
const METODOS_SEGUROS = new Set(['GET', 'HEAD', 'OPTIONS']);

/**
 * Rechaza con 403 `ORIGEN_NO_PERMITIDO`, antes de autenticar, toda solicitud que modifica datos
 * con una cabecera `Origin` distinta del origen configurado de la Pasate_Web (Req. 1.13).
 * Sin `Origin` (servidor a servidor, pruebas, Prueba_Humo) se permite: la autenticación es por
 * Bearer, no por cookies, así que un sitio ajeno no puede usar la sesión del navegador.
 */
export function exigirOrigenWeb(origenWeb: string): MiddlewareHandler<Entorno> {
  return async (c, next) => {
    const origen = c.req.header('origin');
    if (origen !== undefined && origen !== origenWeb && !METODOS_SEGUROS.has(c.req.method)) {
      throw new ErrorPasate('ORIGEN_NO_PERMITIDO', 403, 'Esta solicitud no viene de la web de Pásate.');
    }
    return next();
  };
}
