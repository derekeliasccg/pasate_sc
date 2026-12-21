import { describe, expect, it } from 'vitest';
import { leerContrasenaDemo, leerDestino } from './cli';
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
