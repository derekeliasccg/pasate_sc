// Visibilidad de datos sensibles del Evento (Req. 7.10). Función pura, sin E/S.
import type { CuentaAutorizada, Evento } from './tipos';

/**
 * El Enlace_Acceso se entrega solo a quien tiene una Reserva en el Evento o es Organizador del
 * Club_Anfitrion (Req. 7.10). `tieneReserva` lo determina el servidor con la Reserva guardada de la
 * Sesion; la cuenta sale del Registro_Cuenta, nunca de la solicitud.
 */
export function puedeVerEnlace(cuenta: CuentaAutorizada, evento: Pick<Evento, 'clubId'>, tieneReserva: boolean): boolean {
  if (tieneReserva) return true;
  return cuenta.rol === 'ORGANIZADOR' && cuenta.clubId !== undefined && cuenta.clubId === evento.clubId;
}
