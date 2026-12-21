// Reintentos de la transacción de reserva (design.md, "Transacción de reserva").

/**
 * Reintentos permitidos después de la transacción inicial: como máximo 1 + 5 = 6 escrituras por
 * solicitud. Ante `TransactionConflict` cada reintento va precedido de una espera aleatoria de
 * 20–200 ms. Un `ConditionalCheckFailed` del evento cuya reevaluación aún permite reservar (lectura
 * desfasada) también reintenta, sin espera, y consume este mismo límite. Agotado el límite, la API
 * responde 503 CONFLICTO_TEMPORAL.
 */
export const MAX_REINTENTOS_RESERVA = 5;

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
