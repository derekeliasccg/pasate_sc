import { describe, expect, it } from 'vitest';
import { sanitizarDestino } from './destino';

describe('sanitizarDestino', () => {
  it.each(['/eventos/abc?x=1', '/catalogo?universidad=UG', '/eventos/evt%201', '/'])('R7.13 acepta la ruta interna %s', (d) => {
    expect(sanitizarDestino(d)).toBe(d);
  });

  it.each([
    ['//evil.example'],
    ['/\\evil'],
    ['/eventos\\..\\x'],
    ['https://evil.example'],
    ['javascript:alert(1)'],
    ['%2F%2Fevil.example'],
    ['/%2F/evil.example'],
    ['/%5Cevil.example'],
    ['/\u0000x'],
    ['/eventos\nx'],
    ['/eventos\u007f'],
    ['/%0aeventos'],
    ['/%E0%A4%A'],
    ['eventos/abc'],
    [' /eventos'],
    [''],
  ])('R7.13 rechaza %j y devuelve /', (d) => {
    expect(sanitizarDestino(d)).toBe('/');
  });

  it('R7.13 sin destino (null o undefined) devuelve /', () => {
    expect(sanitizarDestino(null)).toBe('/');
    expect(sanitizarDestino(undefined)).toBe('/');
  });
});
