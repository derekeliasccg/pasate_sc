// Guardas de los scripts de AWS y lectura de `infra/cdk-outputs.json`. Sin red: STS simulado.
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { GetCallerIdentityCommand } from '@aws-sdk/client-sts';
import { argumentosCdk, leerCorreoAlertas } from '../infra';
import { cuentaActual, exigirDestinoAws, MENSAJE_SIN_CREDENCIALES, prepararAws, type Enviador } from './aws';
import { leerSalidas, validarSalidas } from './salidas';

const SALIDAS_PRUEBA = {
  PasateStack: {
    ApiUrl: 'https://abc123def4.execute-api.us-east-1.amazonaws.com/',
    UserPoolId: 'us-east-1_AbCdEf123',
    UserPoolClientId: '1a2b3c4d5e6f7g8h9i0j1k2l3m',
    AmplifyAppId: 'd1a2b3c4d5e6f7',
    AmplifyBranch: 'main',
    WebUrl: 'https://main.d1a2b3c4d5e6f7.amplifyapp.com',
    TableName: 'PasateStack-Pasate1234ABCD-XYZ',
    Region: 'us-east-1',
  },
};

let dir: string;
beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), 'pasate-salidas-'));
});
afterAll(async () => {
  await rm(dir, { recursive: true, force: true });
});

const stsCon = (respuesta: () => Promise<unknown>): Enviador & { llamadas: unknown[] } => {
  const llamadas: unknown[] = [];
  return {
    llamadas,
    send: (c) => {
      llamadas.push(c);
      return respuesta();
    },
  };
};

describe('salidas de PasateStack', () => {
  it('R16.2 valida las salidas del archivo de cdk deploy --outputs-file', async () => {
    const ruta = join(dir, 'cdk-outputs.json');
    await writeFile(ruta, `\uFEFF${JSON.stringify(SALIDAS_PRUEBA)}`, 'utf8');
    expect(await leerSalidas(ruta)).toEqual({
      apiUrl: 'https://abc123def4.execute-api.us-east-1.amazonaws.com',
      userPoolId: 'us-east-1_AbCdEf123',
      userPoolClientId: '1a2b3c4d5e6f7g8h9i0j1k2l3m',
      region: 'us-east-1',
      amplifyAppId: 'd1a2b3c4d5e6f7',
      amplifyBranch: 'main',
      webUrl: 'https://main.d1a2b3c4d5e6f7.amplifyapp.com',
      tableName: 'PasateStack-Pasate1234ABCD-XYZ',
    });
  });

  it('R16.2 sin archivo de salidas indica `npm run deploy`, y rechaza salidas incoherentes', async () => {
    await expect(leerSalidas(join(dir, 'no-existe.json'))).rejects.toThrow(/npm run deploy/);
    const s = SALIDAS_PRUEBA.PasateStack;
    expect(() => validarSalidas({ ...s, WebUrl: 'https://main.dotraapp.amplifyapp.com' })).toThrow(/WebUrl/);
    expect(() => validarSalidas({ ...s, AmplifyAppId: 'x123' })).toThrow(/AmplifyAppId/);
    expect(() => validarSalidas({ ...s, TableName: undefined })).toThrow(/TableName/);
    expect(() => validarSalidas({ ...s, AmplifyBranch: '' })).toThrow(/AmplifyBranch/);
  });
});

describe('guardas de AWS', () => {
  it('R4.11 los scripts de AWS exigen --destino aws explícito', () => {
    expect(() => exigirDestinoAws(['--destino', 'aws'])).not.toThrow();
    expect(() => exigirDestinoAws(['--destino', 'local'])).toThrow(/--destino aws/);
    expect(() => exigirDestinoAws([])).toThrow(/--destino/);
  });

  it('R4.11 sin credenciales de AWS el mensaje indica `aws login`', async () => {
    const sinCredenciales = stsCon(() =>
      Promise.reject(Object.assign(new Error('Could not load credentials from any providers'), { name: 'CredentialsProviderError' })),
    );
    await expect(cuentaActual(sinCredenciales)).rejects.toThrow(MENSAJE_SIN_CREDENCIALES);
    expect(MENSAJE_SIN_CREDENCIALES).toContain('aws login');
    expect(MENSAJE_SIN_CREDENCIALES).toContain('aws configure sso');

    const vencidas = stsCon(() => Promise.reject(Object.assign(new Error('The security token included in the request is expired'), { name: 'ExpiredToken' })));
    await expect(cuentaActual(vencidas)).rejects.toThrow(/aws login/);
  });

  it('R4.11 prepararAws confirma la cuenta con STS y muestra solo su id', async () => {
    const ruta = join(dir, 'salidas-ok.json');
    await writeFile(ruta, JSON.stringify(SALIDAS_PRUEBA), 'utf8');
    const sts = stsCon(() =>
      Promise.resolve({ Account: '123456789012', Arn: 'arn:aws:sts::123456789012:assumed-role/Admin/persona@example.com', UserId: 'X' }),
    );
    const lineas: string[] = [];
    const r = await prepararAws({ argv: ['--destino', 'aws'], rutaSalidas: ruta, sts, log: (l) => lineas.push(l) });
    expect(r.cuenta).toBe('123456789012');
    expect(sts.llamadas[0]).toBeInstanceOf(GetCallerIdentityCommand);
    expect(lineas.join('\n')).toContain('123456789012');
    expect(lineas.join('\n')).not.toContain('persona@example.com');

    await expect(prepararAws({ argv: ['--destino', 'local'], rutaSalidas: ruta, sts })).rejects.toThrow(/--destino aws/);
    const otraRegion = join(dir, 'salidas-otra.json');
    await writeFile(
      otraRegion,
      JSON.stringify({
        ...SALIDAS_PRUEBA.PasateStack,
        ApiUrl: 'https://abc123def4.execute-api.sa-east-1.amazonaws.com',
        UserPoolId: 'sa-east-1_AbCdEf123',
        Region: 'sa-east-1',
      }),
      'utf8',
    );
    await expect(prepararAws({ argv: ['--destino', 'aws'], rutaSalidas: otraRegion, sts })).rejects.toThrow(/us-east-1/);
  });

  it('R16.12 deploy exige PASATE_ALERT_EMAIL y escribe las salidas en cdk-outputs.json', () => {
    expect(() => leerCorreoAlertas({})).toThrow(/PASATE_ALERT_EMAIL/);
    expect(() => leerCorreoAlertas({ PASATE_ALERT_EMAIL: 'no-es-correo' })).toThrow(/formato/);
    expect(argumentosCdk('deploy', ['-c', 'presupuestoUsd=5'], { PASATE_ALERT_EMAIL: 'alertas@example.com' })).toEqual([
      'run', 'deploy', '-w', '@pasate/infra', '--',
      '--outputs-file', 'cdk-outputs.json', '-c', 'alertEmail=alertas@example.com', '-c', 'presupuestoUsd=5',
    ]);
    expect(argumentosCdk('destroy', [], {})).toEqual(['run', 'destroy', '-w', '@pasate/infra', '--']);
    expect(() => argumentosCdk('destroy', ['--force; rm -rf'], {})).toThrow(/no permitido/);
  });
});
