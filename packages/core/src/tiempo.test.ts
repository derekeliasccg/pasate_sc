import { describe, expect, it } from 'vitest';
import { formatearFechaHora, instanteDesdeLocal, intentarInstanteDesdeLocal, partesLocales } from './tiempo';

describe('tiempo (Zona_Horaria_Guayaquil, UTC-5 fijo)', () => {
  it('R6.8 interpreta la fecha y hora del formulario como UTC-5', () => {
    expect(instanteDesdeLocal('2026-12-21', '10:00').toISOString()).toBe('2026-12-21T15:00:00.000Z');
    // 21:30 en Guayaquil ya es el día siguiente en UTC.
    expect(instanteDesdeLocal('2026-12-31', '21:30').toISOString()).toBe('2027-01-01T02:30:00.000Z');
  });

  it('R6.8 ida y vuelta de fecha y hora con ejemplos', () => {
    const ejemplos: [string, string][] = [
      ['2026-12-21', '10:00'],
      ['2026-12-31', '23:59'],
      ['2027-01-01', '00:00'],
      ['2028-02-29', '19:05'],
    ];
    for (const [fecha, hora] of ejemplos) {
      expect(partesLocales(instanteDesdeLocal(fecha, hora))).toEqual({ fecha, hora });
    }
  });

  it('R15.4 partesLocales trunca al minuto y usa la hora de Guayaquil', () => {
    expect(partesLocales(new Date('2026-12-22T04:59:59.999Z'))).toEqual({ fecha: '2026-12-21', hora: '23:59' });
  });

  it('R6.8 rechaza fechas y horas no válidas', () => {
    expect(intentarInstanteDesdeLocal('2026-02-30', '10:00')).toBeNull();
    expect(intentarInstanteDesdeLocal('2026-12-21', '24:00')).toBeNull();
    expect(intentarInstanteDesdeLocal('21/12/2026', '10:00')).toBeNull();
    expect(() => instanteDesdeLocal('2026-13-01', '10:00')).toThrow(RangeError);
  });

  it('R15.4 formatea en español con hora de Guayaquil', () => {
    expect(formatearFechaHora(new Date('2026-12-21T15:00:00Z'))).toBe('lun 21 dic 2026, 10:00');
  });
});
