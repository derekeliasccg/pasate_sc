import { describe, expect, it } from 'vitest';
import { ESPERA_MAX_MS, ESPERA_MIN_MS, msEsperaReintento } from './reintentos';

describe('espera entre reintentos de la reserva', () => {
  it('R9.1 la espera está entre 20 y 200 ms para todo valor aleatorio en [0, 1)', () => {
    expect(msEsperaReintento(0)).toBe(ESPERA_MIN_MS);
    expect(msEsperaReintento(0.999999)).toBe(ESPERA_MAX_MS);
    for (const a of [0.1, 0.5, 0.75, 1, -1, 2]) {
      const ms = msEsperaReintento(a);
      expect(Number.isInteger(ms)).toBe(true);
      expect(ms).toBeGreaterThanOrEqual(ESPERA_MIN_MS);
      expect(ms).toBeLessThanOrEqual(ESPERA_MAX_MS);
    }
  });
});
