// Hash de contraseñas de la Identidad_Local con `scrypt` de `node:crypto` (solo Entorno_Local).
// Lo usan el seed local y, desde la tarea 1.5, el login local. En AWS las contraseñas
// las guarda y verifica Cognito (Req. 2.9).
import { randomBytes, scrypt, timingSafeEqual, type ScryptOptions } from 'node:crypto';

const LARGO_CLAVE = 64;
const LARGO_SAL = 16;
const OPCIONES: ScryptOptions = { N: 16384, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };

export interface HashLocal {
  /** Clave derivada en base64. */
  hash: string;
  /** Sal aleatoria por usuario en base64. */
  sal: string;
}

function derivar(contrasena: string, sal: Buffer): Promise<Buffer> {
  return new Promise((resolver, rechazar) => {
    scrypt(contrasena.normalize('NFKC'), sal, LARGO_CLAVE, OPCIONES, (error, clave) =>
      error ? rechazar(error) : resolver(clave),
    );
  });
}

/** Deriva el hash de una contraseña con una sal aleatoria nueva. */
export async function hashearContrasena(contrasena: string): Promise<HashLocal> {
  const sal = randomBytes(LARGO_SAL);
  const clave = await derivar(contrasena, sal);
  return { hash: clave.toString('base64'), sal: sal.toString('base64') };
}

/** Compara en tiempo constante la contraseña con el hash guardado. */
export async function verificarContrasena(contrasena: string, guardado: HashLocal): Promise<boolean> {
  const esperado = Buffer.from(guardado.hash, 'base64');
  const sal = Buffer.from(guardado.sal, 'base64');
  if (esperado.length !== LARGO_CLAVE || sal.length === 0) return false;
  const obtenido = await derivar(contrasena, sal);
  return timingSafeEqual(obtenido, esperado);
}
