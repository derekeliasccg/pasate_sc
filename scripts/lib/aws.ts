// Guardas comunes de los scripts que actúan sobre AWS (seed, reset, deploy, deploy-web, smoke).
//
// - Exigen `--destino aws` explícito.
// - Leen las salidas de la pila de `infra/cdk-outputs.json` y exigen la región us-east-1.
// - Confirman la identidad con STS `GetCallerIdentity` y muestran solo el id de la cuenta (ni ARN,
//   que puede llevar el nombre o el correo de la sesión SSO, ni credenciales).
// - Las credenciales salen de la cadena por defecto del SDK (perfil, `aws login`, SSO); nunca de
//   archivos del repositorio. Ningún mensaje imprime contraseñas ni tokens.
import { createInterface } from 'node:readline/promises';
import { GetCallerIdentityCommand, STSClient } from '@aws-sdk/client-sts';
import { leerDestino } from './cli';
import { leerSalidas, RUTA_SALIDAS, type SalidasPasate } from './salidas';

/** Región única de Pásate (design.md, decisión de región). */
export const REGION_PASATE = 'us-east-1';

export const MENSAJE_SIN_CREDENCIALES =
  'No hay credenciales de AWS válidas en este equipo. Inicia sesión con `aws login` ' +
  '(o configura SSO con `aws configure sso` y entra con `aws sso login`) y vuelve a ejecutar el comando.';

/** Cliente mínimo con `send`, para inyectar clientes simulados en las pruebas. */
export interface Enviador {
  send(comando: unknown): Promise<unknown>;
}

/** Lanza si el comando no recibió `--destino aws`. */
export function exigirDestinoAws(argv: readonly string[]): void {
  if (leerDestino(argv) !== 'aws') {
    throw new Error('Este comando actúa sobre AWS: ejecútalo con --destino aws.');
  }
}

/** Lanza si las salidas no son de la región de Pásate. */
export function exigirRegion(salidas: Pick<SalidasPasate, 'region'>): void {
  if (salidas.region !== REGION_PASATE) {
    throw new Error(`Las salidas son de la región ${salidas.region}; Pásate solo se despliega en ${REGION_PASATE}.`);
  }
}

const ERRORES_CREDENCIALES = new Set([
  'CredentialsProviderError',
  'ProviderError',
  'TokenProviderError',
  'ExpiredToken',
  'ExpiredTokenException',
  'InvalidClientTokenId',
  'UnrecognizedClientException',
  'SignatureDoesNotMatch',
  'TokenRefreshRequired',
]);

/** `true` si el error del SDK indica que faltan credenciales o que vencieron. */
export function esErrorDeCredenciales(e: unknown): boolean {
  if (typeof e !== 'object' || e === null) return false;
  const { name, message } = e as { name?: unknown; message?: unknown };
  if (typeof name === 'string' && ERRORES_CREDENCIALES.has(name)) return true;
  return typeof message === 'string' && /credential|sso session|token.*(expired|invalid)|aws login/i.test(message);
}

/** Id de la cuenta de AWS de las credenciales actuales. */
export async function cuentaActual(sts: Enviador): Promise<string> {
  let r: { Account?: string };
  try {
    r = (await sts.send(new GetCallerIdentityCommand({}))) as { Account?: string };
  } catch (e) {
    if (esErrorDeCredenciales(e)) throw new Error(MENSAJE_SIN_CREDENCIALES);
    const nombre = e instanceof Error ? e.name : 'Error';
    throw new Error(`No se pudo confirmar la cuenta de AWS con STS (${nombre}).`);
  }
  if (!r.Account || !/^\d{12}$/.test(r.Account)) throw new Error('STS no devolvió un id de cuenta de AWS.');
  return r.Account;
}

export interface ContextoAws {
  salidas: SalidasPasate;
  cuenta: string;
}

export interface OpcionesPrepararAws {
  argv: readonly string[];
  rutaSalidas?: string;
  /** Para pruebas: cliente de STS simulado. */
  sts?: Enviador;
  log?: (linea: string) => void;
}

/**
 * Guardas antes de cualquier lectura o escritura en AWS: `--destino aws`, salidas válidas de
 * us-east-1 y cuenta confirmada con STS. Muestra la cuenta, la región y la pila.
 */
export async function prepararAws(o: OpcionesPrepararAws): Promise<ContextoAws> {
  exigirDestinoAws(o.argv);
  const salidas = await leerSalidas(o.rutaSalidas ?? RUTA_SALIDAS);
  exigirRegion(salidas);
  const sts = o.sts ?? new STSClient({ region: salidas.region });
  const cuenta = await cuentaActual(sts);
  (o.log ?? console.log)(`Cuenta de AWS ${cuenta}, región ${salidas.region}.`);
  return { salidas, cuenta };
}

export interface OpcionesConfirmar {
  entrada?: NodeJS.ReadableStream;
  salida?: NodeJS.WritableStream;
}

/** Pregunta en la terminal y devuelve `true` solo si la respuesta es «si» (o «sí»). */
export async function confirmar(pregunta: string, o: OpcionesConfirmar = {}): Promise<boolean> {
  const rl = createInterface({ input: o.entrada ?? process.stdin, output: o.salida ?? process.stdout });
  try {
    const respuesta = (await rl.question(`${pregunta} Escribe «si» para continuar: `)).trim().toLowerCase();
    return respuesta === 'si' || respuesta === 'sí';
  } finally {
    rl.close();
  }
}

/** `--si` omite la confirmación interactiva. */
export function tieneOpcionSi(argv: readonly string[]): boolean {
  return argv.includes('--si');
}
