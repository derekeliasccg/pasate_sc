// Reintentos de la transacción de reserva ante `TransactionConflict` (design.md, "Transacción de reserva").

/** Intentos totales de la transacción antes de responder 503 CONFLICTO_TEMPORAL. */
export const MAX_INTENTOS_RESERVA = 5;

export const ESPERA_MIN_MS = 20;
export const ESPERA_MAX_MS = 200;

/** Espera en milisegundos para un valor `aleatorio` en [0, 1): entero entre 20 y 200, ambos incluidos. */
export function msEsperaReintento(aleatorio: number): number {
  const acotado = Math.min(Math.max(aleatorio, 0), 1 - Number.EPSILON);
  return ESPERA_MIN_MS + Math.floor(acotado * (ESPERA_MAX_MS - ESPERA_MIN_MS + 1));
}

/** Espera aleatoria real entre reintentos. Las pruebas inyectan una que no espera. */
export function esperarReintentoAleatorio(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, msEsperaReintento(Math.random())));
}
