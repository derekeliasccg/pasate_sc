import { describe, expect, it } from 'vitest';
import { leerConfiguracion } from './config';

const COGNITO = {
  VITE_MODO_IDENTIDAD: 'cognito',
  VITE_API_URL: 'https://abc123defg.execute-api.us-east-1.amazonaws.com/',
  VITE_COGNITO_USER_POOL_ID: 'us-east-1_Ficticio01',
  VITE_COGNITO_CLIENT_ID: '1a2b3c4d5e6f7g8h9i0jklmnop',
};

describe('leerConfiguracion', () => {
  it('R1.1 en modo local usa /api y no exige variables de Cognito', () => {
    expect(leerConfiguracion({})).toEqual({ modoIdentidad: 'local', apiUrl: '/api' });
    expect(leerConfiguracion({ VITE_MODO_IDENTIDAD: 'local', VITE_API_URL: '/otra/' })).toEqual({
      modoIdentidad: 'local',
      apiUrl: '/otra',
    });
  });

  it('R1.1 en modo cognito devuelve la configuración con us-east-1 por defecto', () => {
    expect(leerConfiguracion(COGNITO)).toEqual({
      modoIdentidad: 'cognito',
      apiUrl: 'https://abc123defg.execute-api.us-east-1.amazonaws.com',
      cognito: { userPoolId: 'us-east-1_Ficticio01', userPoolClientId: '1a2b3c4d5e6f7g8h9i0jklmnop', region: 'us-east-1' },
    });
  });

  it('R1.1 en modo cognito falla con un error claro si faltan variables o no tienen formato', () => {
    expect(() => leerConfiguracion({ VITE_MODO_IDENTIDAD: 'cognito' })).toThrow(
      /faltan VITE_API_URL, VITE_COGNITO_USER_POOL_ID, VITE_COGNITO_CLIENT_ID/,
    );
    expect(() => leerConfiguracion({ ...COGNITO, VITE_COGNITO_CLIENT_ID: ' ' })).toThrow(/faltan VITE_COGNITO_CLIENT_ID/);
    expect(() => leerConfiguracion({ ...COGNITO, VITE_API_URL: '/api' })).toThrow(/URL absoluta/);
    expect(() => leerConfiguracion({ ...COGNITO, VITE_API_URL: 'http://abc.execute-api.us-east-1.amazonaws.com' })).toThrow(
      /https/,
    );
    expect(() => leerConfiguracion({ ...COGNITO, VITE_COGNITO_USER_POOL_ID: 'Ficticio01' })).toThrow(/us-east-1_xxxx/);
    expect(() => leerConfiguracion({ ...COGNITO, VITE_MODO_IDENTIDAD: 'otro' })).toThrow(/no es válido/);
  });
});
