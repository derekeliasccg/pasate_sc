import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { generarEnvWeb, variablesDesdeSalidas } from './generar-env-web';

// Valores ficticios con el formato de las salidas reales de PasateStack.
const SALIDAS = {
  ApiUrl: 'https://abc123defg.execute-api.us-east-1.amazonaws.com/',
  UserPoolId: 'us-east-1_Ficticio01',
  UserPoolClientId: '1a2b3c4d5e6f7g8h9i0jklmnop',
  Region: 'us-east-1',
  WebUrl: 'https://main.d1ficticio.amplifyapp.com',
  TableName: 'PasateStack-Tabla-FICTICIA',
};

describe('generar-env-web', () => {
  let carpeta: string;
  beforeEach(async () => {
    carpeta = await mkdtemp(join(tmpdir(), 'pasate-env-web-'));
  });
  afterEach(async () => {
    await rm(carpeta, { recursive: true, force: true });
  });

  it('R1.1 escribe el .env de la web en modo cognito desde cdk-outputs.json', async () => {
    const salidas = join(carpeta, 'cdk-outputs.json');
    await writeFile(salidas, JSON.stringify({ PasateStack: SALIDAS }), 'utf8');
    const destino = join(carpeta, '.env.production.local');

    await generarEnvWeb(salidas, destino);

    const lineas = (await readFile(destino, 'utf8')).split('\n').filter((l) => l !== '' && !l.startsWith('#'));
    expect(lineas).toEqual([
      'VITE_MODO_IDENTIDAD=cognito',
      'VITE_API_URL=https://abc123defg.execute-api.us-east-1.amazonaws.com',
      'VITE_COGNITO_USER_POOL_ID=us-east-1_Ficticio01',
      'VITE_COGNITO_CLIENT_ID=1a2b3c4d5e6f7g8h9i0jklmnop',
      'VITE_COGNITO_REGION=us-east-1',
    ]);
  });

  it('R1.1 acepta el objeto plano de salidas y usa us-east-1 si falta Region', () => {
    const { Region: _region, ...sinRegion } = SALIDAS;
    expect(variablesDesdeSalidas(sinRegion).VITE_COGNITO_REGION).toBe('us-east-1');
  });

  it('R1.1 rechaza salidas inválidas sin escribir el archivo', async () => {
    const casos: [unknown, RegExp][] = [
      [[], /objeto JSON/],
      [{ OtraPila: SALIDAS }, /No se encontraron las salidas/],
      [{ ...SALIDAS, ApiUrl: 'http://abc123defg.execute-api.us-east-1.amazonaws.com' }, /ApiUrl/],
      [{ ...SALIDAS, ApiUrl: 'https://evil.example.com' }, /ApiUrl/],
      [{ ...SALIDAS, ApiUrl: 'https://abc.execute-api.us-west-2.amazonaws.com' }, /región us-west-2/],
      [{ ...SALIDAS, UserPoolId: 'Ficticio01' }, /UserPoolId/],
      [{ ...SALIDAS, UserPoolId: 'us-west-2_Ficticio01' }, /UserPoolId/],
      [{ ...SALIDAS, UserPoolClientId: 'abc\nVITE_MODO_IDENTIDAD=local' }, /UserPoolClientId/],
      [{ ...SALIDAS, UserPoolClientId: '' }, /Falta la salida UserPoolClientId/],
      [{ ...SALIDAS, Region: 'marte' }, /Region/],
    ];
    const destino = join(carpeta, '.env.production.local');
    for (const [salidas, error] of casos) {
      await expect(generarEnvWeb(salidas, destino)).rejects.toThrow(error);
    }
    await expect(readFile(destino, 'utf8')).rejects.toThrow();
  });
});
