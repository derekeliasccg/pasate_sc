import { describe, expect, it } from 'vitest';
import { crearIdentidadLocal, verificarEntornoLocal } from './local';

const sinCredenciales = {
  obtenerCredLocal: async () => null,
  reservarPlazaRegistro: async () => false,
  registrarCuentaLocal: async () => 'CORREO_EXISTENTE' as const,
};
const reloj = () => new Date('2026-12-21T15:00:00.000Z');

describe('Guardia de la Identidad_Local', () => {
  it('R17.6 arranca solo con PASATE_ENTORNO=local fuera de Lambda', () => {
    expect(() => verificarEntornoLocal({ PASATE_ENTORNO: 'local', PASATE_IDENTIDAD: 'local' })).not.toThrow();
    expect(() => verificarEntornoLocal({ PASATE_ENTORNO: 'local' })).not.toThrow();
  });

  it('R17.6 se detiene dentro de AWS Lambda aunque PASATE_ENTORNO sea local', () => {
    expect(() =>
      verificarEntornoLocal({ PASATE_ENTORNO: 'local', PASATE_IDENTIDAD: 'local', AWS_LAMBDA_FUNCTION_NAME: 'pasate-api' }),
    ).toThrow(/Lambda/);
  });

  it('R17.6 se detiene si PASATE_ENTORNO no es local', () => {
    for (const entorno of [undefined, '', 'aws', 'LOCAL']) {
      expect(() => verificarEntornoLocal({ PASATE_ENTORNO: entorno, PASATE_IDENTIDAD: 'local' })).toThrow(/PASATE_ENTORNO=local/);
    }
  });

  it('R17.6 se detiene si PASATE_IDENTIDAD indica otro adaptador', () => {
    expect(() => verificarEntornoLocal({ PASATE_ENTORNO: 'local', PASATE_IDENTIDAD: 'cognito' })).toThrow(/PASATE_IDENTIDAD/);
  });

  it('R17.6 crearIdentidadLocal aplica la guardia antes de crear la clave', () => {
    expect(() => crearIdentidadLocal({ credenciales: sinCredenciales, reloj, env: { PASATE_ENTORNO: 'aws' } })).toThrow();
    expect(() => crearIdentidadLocal({ credenciales: sinCredenciales, reloj, env: { PASATE_ENTORNO: 'local' } })).not.toThrow();
  });
});
