import { describe, expect, it } from 'vitest';
import { LONGITUD_MAX_CONTRASENA } from '@pasate/core';
import { leerContrasenaDemo, leerDestino, validarContrasenaDemo } from './cli';
import { endpointLocal } from './local';

describe('leerContrasenaDemo', () => {
  it('R4.4 falla con un mensaje claro si falta PASATE_DEMO_PASSWORD', () => {
    expect(() => leerContrasenaDemo({})).toThrow(/Falta la variable PASATE_DEMO_PASSWORD/);
    expect(() => leerContrasenaDemo({ PASATE_DEMO_PASSWORD: '   ' })).toThrow(/Falta la variable PASATE_DEMO_PASSWORD/);
  });

  it('R4.4 rechaza el marcador de .env.example y las contraseñas fuera de la política', () => {
    expect(() => leerContrasenaDemo({ PASATE_DEMO_PASSWORD: '<cambia-esta-contrasena>' })).toThrow(/marcador/);
    for (const mala of ['corta1', 'sinnumerosaqui', 'SOLOMAYUSCULAS123']) {
      expect(() => leerContrasenaDemo({ PASATE_DEMO_PASSWORD: mala })).toThrow(/10 caracteres/);
    }
  });

  it('R4.4 devuelve la contraseña del entorno si cumple la política', () => {
    expect(leerContrasenaDemo({ PASATE_DEMO_PASSWORD: 'demo-local-2026' })).toBe('demo-local-2026');
  });

  it.each([
    ['interior', 'demo local 2026'],
    ['inicial', ' demo-local-2026'],
    ['final', 'demo-local-2026 '],
    ['tabulador', 'demo-local-2026\t'],
    ['salto de línea', 'demo-local\n2026'],
    ['espacio no separable', 'demo-local\u00a02026'],
    ['separador de línea Unicode', 'demo-local\u20282026'],
    ['espacio ideográfico', 'demo-local\u30002026'],
    ['NEL (U+0085)', 'demo-local\u00852026'],
    ['carácter de control', 'demo-local\u00072026'],
    ['sustituto suelto', 'demo-local-2026\ud800'],
  ])('R4.4 rechaza una contraseña con %s sin mostrarla', (_caso, mala) => {
    expect(() => leerContrasenaDemo({ PASATE_DEMO_PASSWORD: mala })).toThrow(/espacios en blanco/);
    try {
      validarContrasenaDemo(mala);
    } catch (e) {
      expect((e as Error).message).not.toContain('demo-local');
    }
  });

  it('R4.4 acepta símbolos y letras no ASCII sin espacios', () => {
    for (const buena of ['contraseña-demo-2026', 'demo_local!2026#', 'clave.demo.2026😀']) {
      expect(validarContrasenaDemo(buena)).toBe(buena);
    }
  });

  it('R4.4 acepta el máximo del login (256 caracteres) y rechaza 257 sin mostrar la contraseña', () => {
    expect(LONGITUD_MAX_CONTRASENA).toBe(256);
    const maxima = `a1${'x'.repeat(LONGITUD_MAX_CONTRASENA - 2)}`;
    expect(maxima).toHaveLength(256);
    expect(leerContrasenaDemo({ PASATE_DEMO_PASSWORD: maxima })).toBe(maxima);

    const larga = `${maxima}y`;
    expect(larga).toHaveLength(257);
    expect(() => leerContrasenaDemo({ PASATE_DEMO_PASSWORD: larga })).toThrow(/256 caracteres/);
    try {
      validarContrasenaDemo(larga);
    } catch (e) {
      expect((e as Error).message).not.toContain(larga);
    }
  });
});

describe('leerDestino y endpointLocal', () => {
  it('R4.11 exige --destino local o aws', () => {
    expect(leerDestino(['--destino', 'local'])).toBe('local');
    expect(leerDestino(['--destino=aws'])).toBe('aws');
    expect(() => leerDestino([])).toThrow(/--destino/);
    expect(() => leerDestino(['--destino', 'prod'])).toThrow(/--destino/);
  });

  it('R4.11 solo acepta endpoints de DynamoDB Local', () => {
    expect(endpointLocal({})).toBe('http://localhost:8000');
    expect(endpointLocal({ DYNAMO_ENDPOINT: 'http://127.0.0.1:8000' })).toBe('http://127.0.0.1:8000');
    expect(() => endpointLocal({ DYNAMO_ENDPOINT: 'https://dynamodb.us-east-1.amazonaws.com' })).toThrow(/solo actúa/);
  });
});
