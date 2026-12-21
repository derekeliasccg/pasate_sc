import { describe, expect, it } from 'vitest';
import { capacidadDeBolsa, cupoInterno } from './capacidad';

describe('capacidad', () => {
  it('R8.13 el Cupo_Interno es el aforo menos el Cupo_Externo', () => {
    expect(cupoInterno({ aforo: 30, cupoExterno: 10 })).toBe(20);
    expect(cupoInterno({ aforo: 5, cupoExterno: 0 })).toBe(5);
  });

  it('R8.13 cada tipo de reserva tiene su propia bolsa', () => {
    const e = { aforo: 30, cupoExterno: 10 };
    expect(capacidadDeBolsa(e, 'INTERNA')).toBe(20);
    expect(capacidadDeBolsa(e, 'EXTERNA')).toBe(10);
  });
});
