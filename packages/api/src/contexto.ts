import type { Hono } from 'hono';
import type { RegistroCuenta } from '@pasate/core';
import type { ResolutorIdentidad } from './identidad/tipos';
import type { Logger } from './log';
import type { Repositorio } from './repositorio/tipos';

export interface Dependencias {
  /** Acceso a datos (DynamoDB o memoria). */
  repo: Repositorio;
  /** Adaptador de identidad: claims del autorizador JWT en AWS o token de la Identidad_Local. */
  identidad: ResolutorIdentidad;
  /** Reloj inyectado; las reglas reciben `ahora` como parámetro (Req. 8.14). */
  reloj: () => Date;
  /** Logs JSON sin datos personales (Req. 16.10). */
  log: Logger;
  /** Único origen aceptado en CORS y en los métodos que modifican datos (Req. 1.13). */
  origenWeb: string;
  /**
   * Si la app añade las cabeceras CORS (`true` por defecto, servidor local). En Lambda es `false`:
   * el CORS lo gestiona API Gateway HTTP API, que responde las solicitudes previas OPTIONS e
   * ignora las cabeceras CORS de la integración. Así hay una sola fuente de esas cabeceras.
   * La comprobación de origen de los métodos que modifican datos se aplica siempre.
   */
  corsEnApp?: boolean;
  /** Rutas públicas de la Identidad_Local, montadas en `/local/auth` solo en el Entorno_Local. */
  rutasIdentidadLocal?: Hono;
  /**
   * Espera entre reintentos de la reserva tras un `TransactionConflict`. Por defecto, una espera
   * aleatoria de 20–200 ms (`esperarReintentoAleatorio`); las pruebas inyectan una inmediata.
   */
  esperarReintento?: () => Promise<void>;
}

export interface Variables {
  idSolicitud: string;
  /** Momento de la solicitud, leído una sola vez del reloj inyectado. */
  ahora: Date;
  /** `codigo` de la Respuesta_Error, para el log de la solicitud. */
  codigo?: string;
  subHash?: string;
  /** Registro_Cuenta de la Sesion: única fuente de Universidad, Rol y Club (Req. 1.5). */
  cuenta: RegistroCuenta;
}

export type Entorno = { Variables: Variables };
