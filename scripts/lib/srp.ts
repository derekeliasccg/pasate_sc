// Inicio de sesión SRP en Cognito para la Prueba_Humo, con `node:crypto`, `BigInt` y el cliente
// de Cognito del SDK v3 (InitiateAuth `USER_SRP_AUTH` + RespondToAuthChallenge `PASSWORD_VERIFIER`).
//
// Por qué una implementación propia y no `amazon-cognito-identity-js` ni `aws-amplify/auth`:
// - El cliente de la pila solo admite SRP (`authFlows.userSrp`); no se habilita USER_PASSWORD_AUTH.
// - `amazon-cognito-identity-js` está en mantenimiento y trae dependencias del navegador
//   (`isomorphic-unfetch`, `js-cookie`, `buffer`).
// - `aws-amplify/auth` guarda una sola sesión global por proceso; la prueba necesita dos sesiones
//   a la vez (estudiante y organizadora) y `signOut` revocaría los tokens.
// - El SDK de Cognito ya es dependencia de los scripts (seed y reset), y Node 24 trae BigInt y
//   HMAC/SHA-256. No se agrega ninguna dependencia.
//
// El algoritmo replica el de Amplify v6 (`@aws-amplify/auth/.../utils/srp`): grupo de 3072 bits
// de RFC 5054 con g = 2, k = H(N | g), u = H(A | B), x = H(salt | H(pool + usuario + ":" + contraseña)),
// S = (B − k·gˣ)^(a + u·x) mod N, clave HKDF-SHA256 de 16 bytes con info «Caldera Derived Key» y
// firma HMAC-SHA256(pool + usuario + SECRET_BLOCK + TIMESTAMP). `srp.test.ts` lo compara con la
// implementación de Amplify con los mismos valores. Nunca se imprimen contraseñas ni tokens.
import { createHash, createHmac, randomBytes } from 'node:crypto';
import { InitiateAuthCommand, RespondToAuthChallengeCommand } from '@aws-sdk/client-cognito-identity-provider';
import type { Enviador } from './aws';

export const N_HEX =
  'FFFFFFFFFFFFFFFFC90FDAA22168C234C4C6628B80DC1CD1' +
  '29024E088A67CC74020BBEA63B139B22514A08798E3404DD' +
  'EF9519B3CD3A431B302B0A6DF25F14374FE1356D6D51C245' +
  'E485B576625E7EC6F44C42E9A637ED6B0BFF5CB6F406B7ED' +
  'EE386BFB5A899FA5AE9F24117C4B1FE649286651ECE45B3D' +
  'C2007CB8A163BF0598DA48361C55D39A69163FA8FD24CF5F' +
  '83655D23DCA3AD961C62F356208552BB9ED529077096966D' +
  '670C354E4ABC9804F1746C08CA18217C32905E462E36CE3B' +
  'E39E772C180E86039B2783A2EC07A28FB5C55DF06F4C52C9' +
  'DE2BCBF6955817183995497CEA956AE515D2261898FA0510' +
  '15728E5A8AAAC42DAD33170D04507A33A85521ABDF1CBA64' +
  'ECFB850458DBEF0A8AEA71575D060C7DB3970F85A6E1E4C7' +
  'ABF5AE8CDB0933D71E8C94E04A25619DCEE3D2261AD2EE6B' +
  'F12FFA06D98A0864D87602733EC86A64521F2B18177B200C' +
  'BBE117577A615D6C770988C0BAD946E208E24FA074E5AB31' +
  '43DB5BFCE0FD108E4B82D120A93AD2CAFFFFFFFFFFFFFFFF';

export const N = BigInt(`0x${N_HEX}`);
export const G = 2n;

/** Hex de longitud par, con `00` delante si el bit más significativo está activo (como Amplify). */
export function hexConSigno(n: bigint): string {
  if (n < 0n) throw new Error('hexConSigno solo admite enteros no negativos.');
  let h = n.toString(16);
  if (h.length % 2 !== 0) h = `0${h}`;
  return /^[89a-f]/i.test(h) ? `00${h}` : h;
}

const sha256 = (datos: Buffer | string) => createHash('sha256').update(datos).digest();
/** SHA-256 de los bytes de un hex, como hex de 64 caracteres. */
export const hashDeHex = (hex: string) => sha256(Buffer.from(hex, 'hex')).toString('hex');
const enteroDeHex = (hex: string) => BigInt(`0x${hex}`);

export const K = enteroDeHex(hashDeHex(hexConSigno(N) + hexConSigno(G)));

/** base^exp mod m con exponenciación binaria. */
export function potenciaModular(base: bigint, exp: bigint, m: bigint): bigint {
  let resultado = 1n;
  let b = ((base % m) + m) % m;
  let e = exp;
  while (e > 0n) {
    if (e & 1n) resultado = (resultado * b) % m;
    b = (b * b) % m;
    e >>= 1n;
  }
  return resultado;
}

export interface ValorEfimero {
  a: bigint;
  A: bigint;
}

/** Valor efímero del cliente: `a` de 128 bytes aleatorios y A = gᵃ mod N (A mod N ≠ 0). */
export function valorEfimero(bytes: Buffer = randomBytes(128)): ValorEfimero {
  const a = enteroDeHex(bytes.toString('hex'));
  const A = potenciaModular(G, a, N);
  if (A % N === 0n) throw new Error('Valor SRP inválido: A mod N es 0.');
  return { a, A };
}

/** u = H(A | B); lanza si es 0. */
export function calcularU(A: bigint, B: bigint): bigint {
  const u = enteroDeHex(hashDeHex(hexConSigno(A) + hexConSigno(B)));
  if (u === 0n) throw new Error('Valor SRP inválido: u es 0.');
  return u;
}

/** x = H(salt | H(pool + usuario + ":" + contraseña)). */
export function calcularX(nombrePool: string, usuario: string, contrasena: string, salt: bigint): bigint {
  const hashUsuario = sha256(`${nombrePool}${usuario}:${contrasena}`).toString('hex');
  return enteroDeHex(hashDeHex(hexConSigno(salt) + hashUsuario));
}

/** HKDF-SHA256 de un bloque con info «Caldera Derived Key» || 0x01, truncada a 16 bytes. */
export function hkdf(ikm: Buffer, sal: Buffer): Buffer {
  const prk = createHmac('sha256', sal).update(ikm).digest();
  const info = Buffer.concat([Buffer.from('Caldera Derived Key', 'utf8'), Buffer.from([1])]);
  return createHmac('sha256', prk).update(info).digest().subarray(0, 16);
}

export interface EntradaClave {
  nombrePool: string;
  usuario: string;
  contrasena: string;
  /** SRP_B del reto, en hex. */
  srpB: string;
  /** SALT del reto, en hex. */
  salt: string;
  efimero: ValorEfimero;
}

/** Clave de autenticación de 16 bytes del cliente (`getPasswordAuthenticationKey` de Amplify). */
export function claveAutenticacion(e: EntradaClave): Buffer {
  const B = enteroDeHex(e.srpB);
  if (B % N === 0n) throw new Error('Valor SRP inválido: B mod N es 0.');
  const u = calcularU(e.efimero.A, B);
  const x = calcularX(e.nombrePool, e.usuario, e.contrasena, enteroDeHex(e.salt));
  const base = B - K * potenciaModular(G, x, N);
  const S = potenciaModular(base, e.efimero.a + u * x, N);
  return hkdf(Buffer.from(hexConSigno(S), 'hex'), Buffer.from(hexConSigno(u), 'hex'));
}

const DIAS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MESES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const dos = (n: number) => String(n).padStart(2, '0');

/** TIMESTAMP de Cognito en UTC: `Tue Dec 1 09:05:07 UTC 2026` (día sin relleno, como Amplify). */
export function marcaTiempo(d: Date): string {
  return (
    `${DIAS[d.getUTCDay()]} ${MESES[d.getUTCMonth()]} ${d.getUTCDate()} ` +
    `${dos(d.getUTCHours())}:${dos(d.getUTCMinutes())}:${dos(d.getUTCSeconds())} UTC ${d.getUTCFullYear()}`
  );
}

/** PASSWORD_CLAIM_SIGNATURE: HMAC-SHA256(clave, pool + usuario + SECRET_BLOCK + TIMESTAMP) en base64. */
export function firmaReto(clave: Buffer, nombrePool: string, usuario: string, bloqueSecreto: string, marca: string): string {
  return createHmac('sha256', clave)
    .update(Buffer.concat([Buffer.from(nombrePool, 'utf8'), Buffer.from(usuario, 'utf8'), Buffer.from(bloqueSecreto, 'base64'), Buffer.from(marca, 'utf8')]))
    .digest('base64');
}

export interface OpcionesSesionSrp {
  userPoolId: string;
  clientId: string;
  correo: string;
  contrasena: string;
  /** Para pruebas: reloj y valor efímero fijos. */
  ahora?: () => Date;
  efimero?: ValorEfimero;
}

export class ErrorInicioSesion extends Error {
  override name = 'ErrorInicioSesion';
}

/**
 * Inicia sesión con SRP y devuelve el Token_Acceso. Los errores no incluyen la contraseña, el
 * correo ni los tokens.
 */
export async function iniciarSesionSrp(cognito: Enviador, o: OpcionesSesionSrp): Promise<string> {
  const nombrePool = o.userPoolId.split('_')[1] ?? '';
  if (nombrePool === '') throw new ErrorInicioSesion('UserPoolId sin nombre de pool.');
  const efimero = o.efimero ?? valorEfimero();
  try {
    const inicio = (await cognito.send(
      new InitiateAuthCommand({
        AuthFlow: 'USER_SRP_AUTH',
        ClientId: o.clientId,
        AuthParameters: { USERNAME: o.correo, SRP_A: efimero.A.toString(16) },
      }),
    )) as { ChallengeName?: string; ChallengeParameters?: Record<string, string>; Session?: string };
    if (inicio.ChallengeName !== 'PASSWORD_VERIFIER') {
      throw new ErrorInicioSesion(`Cognito respondió con el reto ${inicio.ChallengeName ?? 'ninguno'} en lugar de PASSWORD_VERIFIER.`);
    }
    const p = inicio.ChallengeParameters ?? {};
    const usuario = p.USER_ID_FOR_SRP;
    if (!usuario || !p.SRP_B || !p.SALT || !p.SECRET_BLOCK) {
      throw new ErrorInicioSesion('El reto PASSWORD_VERIFIER de Cognito está incompleto.');
    }
    const clave = claveAutenticacion({ nombrePool, usuario, contrasena: o.contrasena, srpB: p.SRP_B, salt: p.SALT, efimero });
    const marca = marcaTiempo((o.ahora ?? (() => new Date()))());
    const respuesta = (await cognito.send(
      new RespondToAuthChallengeCommand({
        ChallengeName: 'PASSWORD_VERIFIER',
        ClientId: o.clientId,
        ...(inicio.Session ? { Session: inicio.Session } : {}),
        ChallengeResponses: {
          USERNAME: usuario,
          PASSWORD_CLAIM_SECRET_BLOCK: p.SECRET_BLOCK,
          TIMESTAMP: marca,
          PASSWORD_CLAIM_SIGNATURE: firmaReto(clave, nombrePool, usuario, p.SECRET_BLOCK, marca),
        },
      }),
    )) as { ChallengeName?: string; AuthenticationResult?: { AccessToken?: string } };
    const token = respuesta.AuthenticationResult?.AccessToken;
    if (!token) {
      throw new ErrorInicioSesion(`Cognito pidió el paso ${respuesta.ChallengeName ?? 'desconocido'}, que la demo no admite.`);
    }
    return token;
  } catch (e) {
    if (e instanceof ErrorInicioSesion) throw e;
    const nombre = typeof (e as { name?: unknown })?.name === 'string' ? (e as { name: string }).name : 'Error';
    if (nombre === 'NotAuthorizedException' || nombre === 'UserNotFoundException') {
      throw new ErrorInicioSesion('Cognito rechazó las credenciales (¿se ejecutó `npm run seed:aws` con la misma PASATE_DEMO_PASSWORD?).');
    }
    throw new ErrorInicioSesion(`Falló el inicio de sesión SRP en Cognito (${nombre}).`);
  }
}
