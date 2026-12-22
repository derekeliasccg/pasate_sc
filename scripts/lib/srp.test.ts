// SRP de la Prueba_Humo. Dos comprobaciones complementarias:
// 1. Con los mismos valores (a, B, salt, contraseña, SECRET_BLOCK, fecha), la clave y la firma son
//    idénticas a las de Amplify v6, la implementación que usa la web contra Cognito real. Se
//    importan sus módulos SRP internos por ruta de archivo (no forman parte de su API pública).
// 2. El flujo completo InitiateAuth → RespondToAuthChallenge funciona contra un Cognito simulado
//    que verifica la firma con la fórmula del servidor, S = (A·vᵘ)ᵇ mod N.
import { randomBytes } from 'node:crypto';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { InitiateAuthCommand, RespondToAuthChallengeCommand } from '@aws-sdk/client-cognito-identity-provider';
import { CognitoFalso } from '../test/apoyo/cognitoFalso';
import { RAIZ_REPO } from './salidas';
import { claveAutenticacion, ErrorInicioSesion, firmaReto, iniciarSesionSrp, marcaTiempo, N, valorEfimero } from './srp';

const SRP_AMPLIFY = join(RAIZ_REPO, 'node_modules', '@aws-amplify', 'auth', 'dist', 'esm', 'providers', 'cognito', 'utils', 'srp');
const importarAmplify = (archivo: string) => import(pathToFileURL(join(SRP_AMPLIFY, archivo)).href);

let AuthenticationHelper: any;
let BigInteger: any;
let getSignatureString: (o: Record<string, unknown>) => string;
let getNowString: () => string;

beforeAll(async () => {
  AuthenticationHelper = (await importarAmplify(join('AuthenticationHelper', 'AuthenticationHelper.mjs'))).default;
  BigInteger = (await importarAmplify(join('BigInteger', 'BigInteger.mjs'))).default;
  getSignatureString = (await importarAmplify('getSignatureString.mjs')).getSignatureString;
  getNowString = (await importarAmplify('getNowString.mjs')).getNowString;
});

afterEach(() => {
  vi.useRealTimers();
});

const POOL = 'us-east-1_PruebaSrp1';
const CLIENTE = 'clientedeprueba123';
const NOMBRE_POOL = 'PruebaSrp1';

describe('SRP compatible con Amplify v6', () => {
  it('R21.4 la clave HKDF y PASSWORD_CLAIM_SIGNATURE coinciden con las de Amplify para los mismos valores', async () => {
    // Sales con y sin bit alto y con ceros a la izquierda, que cambian el relleno de hexConSigno.
    const sales = ['00a1b2c3d4e5f60718293a4b5c6d7e8f', 'f1e2d3c4b5a697887766554433221100', '7f', randomBytes(16).toString('hex')];
    for (let i = 0; i < 12; i++) {
      const efimero = valorEfimero(randomBytes(128));
      const B = BigInt(`0x${randomBytes(384).toString('hex')}`) % N;
      const salt = sales[i % sales.length] as string;
      const usuario = `usuario-${i}-${randomBytes(4).toString('hex')}`;
      const contrasena = `prueba-${randomBytes(6).toString('hex')}-1ñ`;
      const bloque = randomBytes(64).toString('base64');
      const fecha = 'Tue Dec 1 09:05:07 UTC 2026';

      const propia = claveAutenticacion({ nombrePool: NOMBRE_POOL, usuario, contrasena, srpB: B.toString(16), salt, efimero });

      const ayudante = new AuthenticationHelper({
        userPoolName: NOMBRE_POOL,
        a: new BigInteger(efimero.a.toString(16), 16),
        g: new BigInteger('2', 16),
        A: new BigInteger(efimero.A.toString(16), 16),
        N: new BigInteger(N.toString(16), 16),
      });
      const deAmplify: Uint8Array = await ayudante.getPasswordAuthenticationKey({
        username: usuario,
        password: contrasena,
        serverBValue: new BigInteger(B.toString(16), 16),
        salt: new BigInteger(salt, 16),
      });
      expect(Buffer.from(propia).toString('hex')).toBe(Buffer.from(deAmplify).toString('hex'));

      const firmaAmplify = getSignatureString({
        userPoolName: NOMBRE_POOL,
        username: usuario,
        challengeParameters: { SECRET_BLOCK: bloque },
        dateNow: fecha,
        hkdf: deAmplify,
      });
      expect(firmaReto(propia, NOMBRE_POOL, usuario, bloque, fecha)).toBe(firmaAmplify);
    }
  });

  it('R21.4 TIMESTAMP tiene el mismo formato que el de Amplify (día sin relleno, horas con dos dígitos)', () => {
    vi.useFakeTimers();
    for (const iso of ['2026-12-01T09:05:07Z', '2026-12-22T23:59:00Z', '2027-02-09T00:00:09Z']) {
      const fecha = new Date(iso);
      vi.setSystemTime(fecha);
      expect(marcaTiempo(fecha)).toBe(getNowString());
    }
    expect(marcaTiempo(new Date('2026-12-01T09:05:07Z'))).toBe('Tue Dec 1 09:05:07 UTC 2026');
  });
});

describe('iniciarSesionSrp contra un Cognito simulado', () => {
  it('R21.4 inicia sesión con USER_SRP_AUTH y devuelve el Token_Acceso', async () => {
    const cognito = new CognitoFalso(POOL, CLIENTE);
    const contrasena = `demo-${randomBytes(6).toString('hex')}-1`;
    const u = cognito.registrar('lucia.mendoza@ug.demo.test', contrasena);

    const token = await iniciarSesionSrp(cognito, { userPoolId: POOL, clientId: CLIENTE, correo: 'lucia.mendoza@ug.demo.test', contrasena });
    expect(token).toBe(`token-${u.sub}`);

    const [inicio, reto] = cognito.llamadas;
    expect(inicio?.comando).toBe(InitiateAuthCommand.name);
    expect(inicio?.input).toMatchObject({ AuthFlow: 'USER_SRP_AUTH', ClientId: CLIENTE, AuthParameters: { USERNAME: 'lucia.mendoza@ug.demo.test' } });
    expect(inicio?.input.AuthParameters).not.toHaveProperty('PASSWORD');
    expect(reto?.comando).toBe(RespondToAuthChallengeCommand.name);
    expect(reto?.input).toMatchObject({ ChallengeName: 'PASSWORD_VERIFIER', ChallengeResponses: { USERNAME: u.sub } });
    expect(JSON.stringify(cognito.llamadas)).not.toContain(contrasena);
  });

  it('R21.5 una contraseña incorrecta falla con un mensaje sin la contraseña ni el correo', async () => {
    const cognito = new CognitoFalso(POOL, CLIENTE);
    cognito.registrar('valeria.ortiz@espol.demo.test', 'correcta-2026-1');
    const mala = 'incorrecta-2026-1';
    const error = await iniciarSesionSrp(cognito, {
      userPoolId: POOL,
      clientId: CLIENTE,
      correo: 'valeria.ortiz@espol.demo.test',
      contrasena: mala,
    }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ErrorInicioSesion);
    expect((error as Error).message).toMatch(/rechazó las credenciales/);
    expect((error as Error).message).not.toContain(mala);
    expect((error as Error).message).not.toContain('valeria');
  });
});
