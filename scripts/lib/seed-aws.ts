// Demo_Seed y restablecimiento en AWS (Req. 4.4, 4.11): Cognito + DynamoDB de PasateStack.
//
// Cuentas_Demo en Cognito:
// - `AdminCreateUser` con `MessageAction: 'SUPPRESS'` (no se envía correo) y los atributos
//   `email`, `given_name`, `family_name` y `email_verified=true`.
// - `AdminSetUserPassword` permanente con `PASATE_DEMO_PASSWORD` (deja la cuenta CONFIRMED,
//   sin cambio de contraseña obligatorio).
// - `AdminGetUser` para leer el `sub` real, que sustituye a los `sub` deterministas del dataset.
//
// Procedencia de las Cuentas_Demo (revisión de Codex 9.7). Antes de reutilizar el `sub` de un
// usuario de Cognito que ya tiene el correo de una Cuenta_Demo, el seed comprueba que ese `sub`
// tiene en la tabla un Registro_Cuenta demo coherente: `esDemo: true`, `creadoPorRegistro: false`
// y el mismo correo, Rol, Universidad y Club que el dataset. Si no lo tiene (no hay registro, lo
// creó el auto-registro o el Rol o el Club difieren), el usuario no lo creó el seed: puede ser una
// persona que se registró con el correo de una organizadora antes de que esos correos quedaran
// reservados. El seed y el reset se detienen entonces SIN escribir nada en Cognito ni en DynamoDB.
// Nunca se asigna el Rol ORGANIZADOR a un `sub` que el seed no creó.
//
// Cambiar la contraseña de ese usuario no bastaría: los Tokens_Acceso que ya tenga siguen siendo
// válidos hasta su expiración (hasta 60 min, y el Token_Refresco hasta 8 h), y la Pasate_API lee
// el Rol del Registro_Cuenta en cada solicitud, así que en cuanto el seed escribiera el Rol
// ORGANIZADOR, esa sesión ya abierta lo tendría.
//
// Solo se crea un usuario cuando su correo no existe en Cognito: un `sub` nuevo no puede estar en
// manos de nadie más. Ni `AdminCreateUser` ni `AdminSetUserPassword` disparan PostConfirmation.
//
// En AWS no se escriben credenciales de la Identidad_Local (`LOCALAUTH#`).
import {
  AdminCreateUserCommand,
  AdminDeleteUserCommand,
  AdminGetUserCommand,
  AdminSetUserPasswordCommand,
  ListUsersCommand,
  type AttributeType,
} from '@aws-sdk/client-cognito-identity-provider';
import { GetCommand, type DynamoDBDocumentClient } from '@aws-sdk/lib-dynamodb';
import { clave, type ItemCredLocal } from '@pasate/api/items';
import { normalizarCorreo, type RegistroCuenta } from '@pasate/core';
import { crearDatosDemo, type DatosDemo } from '../datos-demo';
import type { Enviador } from './aws';
import { validarContrasenaDemo } from './cli';
import {
  claveTexto,
  escribirItemsSeed,
  escribirLotes,
  itemsDeDatos,
  listarClaves,
  type ItemSeed,
  type ResumenSeed,
} from './seed-local';

/** Ítems que se escriben en AWS: todos los del seed salvo las credenciales locales. */
export type ItemAws = Exclude<ItemSeed, ItemCredLocal>;

export interface DependenciasSeedAws {
  cognito: Enviador;
  doc: DynamoDBDocumentClient;
  userPoolId: string;
  tabla: string;
  log?: (linea: string) => void;
}

export interface OpcionesSeedAws {
  ahora: Date;
  contrasena: string;
}

function nombreError(e: unknown): string {
  return typeof e === 'object' && e !== null && typeof (e as { name?: unknown }).name === 'string'
    ? (e as { name: string }).name
    : '';
}

function atributo(atributos: AttributeType[] | undefined, nombre: string): string | undefined {
  return atributos?.find((a) => a.Name === nombre)?.Value;
}

// ---------- Inspección (solo lecturas) ----------

/** `sub` del usuario de Cognito con ese correo, o `undefined` si no existe. Solo lee. */
export async function subDeCorreo(cognito: Enviador, userPoolId: string, correo: string): Promise<string | undefined> {
  let usuario: { UserAttributes?: AttributeType[] };
  try {
    usuario = (await cognito.send(new AdminGetUserCommand({ UserPoolId: userPoolId, Username: correo }))) as {
      UserAttributes?: AttributeType[];
    };
  } catch (e) {
    if (nombreError(e) === 'UserNotFoundException') return undefined;
    throw e;
  }
  const sub = atributo(usuario.UserAttributes, 'sub');
  if (!sub) throw new Error('Cognito no devolvió el sub de un usuario existente.');
  return sub;
}

/**
 * Motivo por el que el Registro_Cuenta guardado para `sub` no prueba que el seed creó esa Cuenta_Demo,
 * o `null` si es coherente con `esperada`.
 */
export function motivoIncoherencia(guardado: object | undefined, sub: string, esperada: RegistroCuenta): string | null {
  if (!guardado) return 'no hay Registro_Cuenta para ese sub';
  const item = guardado as Record<string, unknown>;
  if (item.entidad !== 'CUENTA' || item.sub !== sub) return 'el Registro_Cuenta no corresponde a ese sub';
  if (item.creadoPorRegistro !== false) return 'el Registro_Cuenta lo creó el auto-registro';
  if (item.esDemo !== true) return 'el Registro_Cuenta no está marcado como demo';
  if (typeof item.correo !== 'string' || normalizarCorreo(item.correo) !== normalizarCorreo(esperada.correo)) {
    return 'el correo del Registro_Cuenta no coincide';
  }
  if (item.rol !== esperada.rol || item.universidad !== esperada.universidad || (item.clubId ?? null) !== (esperada.clubId ?? null)) {
    return 'el Rol, la Universidad o el Club del Registro_Cuenta no coinciden con el dataset';
  }
  return null;
}

export interface ProcedenciaDemo {
  /** `sub` del dataset → `sub` de Cognito de las Cuentas_Demo existentes con registro demo coherente. */
  verificadas: Map<string, string>;
  /** Cuentas_Demo cuyo correo no existe en Cognito: el seed las creará. */
  faltantes: RegistroCuenta[];
}

/** Error de colisión: un usuario de Cognito con correo demo que el seed no creó. */
export class ColisionCuentaDemo extends Error {
  override readonly name = 'ColisionCuentaDemo';
}

function mensajeColision(colisiones: readonly string[]): string {
  return [
    'Hay usuarios en Cognito con el correo de una Cuenta_Demo cuyo sub no tiene un Registro_Cuenta demo coherente:',
    ...colisiones.map((c) => `  - ${c}`),
    'No se modificó nada en Cognito ni en DynamoDB. El seed nunca asigna el Rol de una Cuenta_Demo a un usuario que no creó.',
    'Para resolverlo, revisa cada usuario en el User Pool (consola de Cognito, buscando por correo) y, si no es una',
    'cuenta demo creada por el seed, bórralo. Luego vuelve a ejecutar el comando, que creará la Cuenta_Demo con un sub nuevo.',
    'Cambiar su contraseña no basta: sus tokens ya emitidos siguen vigentes y la API lee el Rol en cada solicitud.',
  ].join('\n');
}

/**
 * Determina, solo con lecturas, qué Cuentas_Demo existen en Cognito con un registro demo coherente
 * y cuáles faltan. Lanza {@link ColisionCuentaDemo} si algún correo demo pertenece a un usuario
 * cuyo `sub` no tiene un registro demo coherente.
 */
export async function inspeccionarProcedencia(
  deps: Pick<DependenciasSeedAws, 'cognito' | 'doc' | 'userPoolId' | 'tabla'>,
  cuentas: readonly RegistroCuenta[],
): Promise<ProcedenciaDemo> {
  const verificadas = new Map<string, string>();
  const faltantes: RegistroCuenta[] = [];
  const colisiones: string[] = [];
  for (const c of cuentas) {
    const sub = await subDeCorreo(deps.cognito, deps.userPoolId, c.correo);
    if (sub === undefined) {
      faltantes.push(c);
      continue;
    }
    const r = await deps.doc.send(new GetCommand({ TableName: deps.tabla, Key: clave.cuenta(sub), ConsistentRead: true }));
    const motivo = motivoIncoherencia(r.Item, sub, c);
    if (motivo === null) verificadas.set(c.sub, sub);
    else colisiones.push(`${c.sub} (${c.correo}, Rol ${c.rol}): ${motivo}`);
  }
  if (colisiones.length > 0) throw new ColisionCuentaDemo(mensajeColision(colisiones));
  return { verificadas, faltantes };
}

// ---------- Escritura ----------

/**
 * Crea en Cognito las Cuentas_Demo que faltan y devuelve el mapa `sub` del dataset → `sub` nuevo.
 * Si entre la inspección y la creación apareció un usuario con ese correo, se detiene sin
 * adoptarlo (`UsernameExistsException` → {@link ColisionCuentaDemo}).
 */
export async function crearUsuariosDemo(
  cognito: Enviador,
  userPoolId: string,
  faltantes: readonly RegistroCuenta[],
): Promise<Map<string, string>> {
  const mapa = new Map<string, string>();
  for (const c of faltantes) {
    try {
      await cognito.send(
        new AdminCreateUserCommand({
          UserPoolId: userPoolId,
          Username: c.correo,
          MessageAction: 'SUPPRESS',
          UserAttributes: [
            { Name: 'email', Value: c.correo },
            { Name: 'given_name', Value: c.nombre },
            { Name: 'family_name', Value: c.apellido },
            { Name: 'email_verified', Value: 'true' },
          ],
        }),
      );
    } catch (e) {
      if (nombreError(e) === 'UsernameExistsException') {
        throw new ColisionCuentaDemo(
          mensajeColision([`${c.sub} (${c.correo}, Rol ${c.rol}): el usuario apareció en Cognito durante el seed`]),
        );
      }
      throw e;
    }
    const sub = await subDeCorreo(cognito, userPoolId, c.correo);
    if (!sub) throw new Error(`Cognito no devolvió el sub de la Cuenta_Demo ${c.sub}.`);
    mapa.set(c.sub, sub);
  }
  return mapa;
}

/** Fija la contraseña permanente de las Cuentas_Demo. Nunca imprime la contraseña. */
export async function fijarContrasenasDemo(
  cognito: Enviador,
  userPoolId: string,
  cuentas: readonly RegistroCuenta[],
  contrasena: string,
): Promise<void> {
  for (const c of cuentas) {
    await cognito.send(
      new AdminSetUserPasswordCommand({ UserPoolId: userPoolId, Username: c.correo, Password: contrasena, Permanent: true }),
    );
  }
}

/**
 * Sustituye los `sub` deterministas del dataset por los `sub` reales de Cognito en las cuentas
 * (`PK USER#sub`, `sub`) y en las reservas (`SK RES#sub`, `GSI2PK USER#sub`, `sub`), y descarta las
 * credenciales locales. Función pura: no modifica `items`.
 * Lanza si una cuenta o reserva no tiene `sub` en el mapa o si el mapa no es inyectivo.
 */
export function mapearSubs(items: readonly ItemSeed[], mapa: ReadonlyMap<string, string>): ItemAws[] {
  const destinos = [...mapa.values()];
  if (destinos.some((s) => s.trim() === '')) throw new Error('El mapa de sub tiene valores vacíos.');
  if (new Set(destinos).size !== destinos.length) throw new Error('El mapa de sub asigna el mismo sub a dos cuentas.');
  const nuevo = (sub: string): string => {
    const s = mapa.get(sub);
    if (s === undefined) throw new Error(`Falta el sub de Cognito de la cuenta ${sub}.`);
    return s;
  };
  const resultado: ItemAws[] = [];
  for (const item of items) {
    switch (item.entidad) {
      case 'CRED_LOCAL':
        break;
      case 'CUENTA': {
        const sub = nuevo(item.sub);
        resultado.push({ ...item, PK: `USER#${sub}`, sub });
        break;
      }
      case 'RESERVA': {
        const sub = nuevo(item.sub);
        resultado.push({ ...item, SK: `RES#${sub}`, GSI2PK: `USER#${sub}`, sub });
        break;
      }
      default:
        resultado.push({ ...item });
    }
  }
  return resultado;
}

function resumen(datos: DatosDemo, items: readonly unknown[]): ResumenSeed {
  return {
    clubes: datos.clubes.length,
    cuentas: datos.cuentas.length,
    eventos: datos.eventos.length,
    reservas: datos.reservas.length,
    items: items.length,
  };
}

/**
 * Claves del seed que ya se pueden conocer durante la inspección: todas salvo las cuentas y
 * reservas de las Cuentas_Demo que faltan en Cognito, cuyo `sub` todavía no existe. Un ítem de la
 * tabla que no está aquí no es del seed: ningún ítem guardado puede llevar un `sub` que Cognito
 * aún no ha generado.
 */
export function clavesConocidasDelSeed(datos: DatosDemo, verificadas: ReadonlyMap<string, string>): Set<string> {
  const conocidos = itemsDeDatos(datos).filter(
    (i) => (i.entidad !== 'CUENTA' && i.entidad !== 'RESERVA') || verificadas.has(i.sub),
  );
  return new Set(mapearSubs(conocidos, verificadas).map(claveTexto));
}

/**
 * Escribe el Demo_Seed en AWS (`npm run seed:aws`). Idempotente: con las mismas cuentas de
 * Cognito, reescribe los mismos ítems con su estado inicial y no borra nada.
 *
 * Primero inspecciona y decide; solo después escribe (revisión de Codex 9.7), para no dejar
 * Cognito modificado cuando el seed no puede continuar:
 * 1. Valida la contraseña (sin llamadas a AWS).
 * 2. Solo lecturas: usuarios de Cognito con correo demo, sus Registros_Cuenta y las claves de la
 *    tabla. Se detiene si hay una colisión de procedencia o ítems que no son del seed (cuentas
 *    registradas, reservas o eventos nuevos; pide `npm run reset:aws`).
 * 3. Escrituras: crea las Cuentas_Demo que faltan, escribe la tabla y fija las contraseñas.
 */
export async function sembrarAws(deps: DependenciasSeedAws, o: OpcionesSeedAws): Promise<ResumenSeed> {
  validarContrasenaDemo(o.contrasena);
  const log = deps.log ?? (() => undefined);
  const datos = crearDatosDemo(o.ahora);

  // Inspección: solo lecturas.
  const procedencia = await inspeccionarProcedencia(deps, datos.cuentas);
  const delSeed = clavesConocidasDelSeed(datos, procedencia.verificadas);
  const ajenos = (await listarClaves(deps.doc, deps.tabla)).filter((c) => !delSeed.has(claveTexto(c)));
  if (ajenos.length > 0) {
    throw new Error(
      `La tabla ${deps.tabla} tiene ${ajenos.length} ítems que no son del seed (reservas, eventos o cuentas nuevas). ` +
        'No se modificó nada. Para volver al estado inicial usa `npm run reset:aws`.',
    );
  }

  // Escritura.
  const creadas = await crearUsuariosDemo(deps.cognito, deps.userPoolId, procedencia.faltantes);
  const items = mapearSubs(itemsDeDatos(datos), new Map([...procedencia.verificadas, ...creadas]));
  await escribirItemsSeed(deps.doc, deps.tabla, items);
  await fijarContrasenasDemo(deps.cognito, deps.userPoolId, datos.cuentas, o.contrasena);
  log(`Cuentas_Demo en Cognito: ${creadas.size} creadas, ${procedencia.verificadas.size} ya existían; contraseñas fijadas.`);
  return resumen(datos, items);
}

/** Usuarios de Cognito cuyo correo no es de una Cuenta_Demo (los creados por registro). */
export async function listarUsuariosNoDemo(
  cognito: Enviador,
  userPoolId: string,
  correosDemo: ReadonlySet<string>,
): Promise<string[]> {
  const usuarios: string[] = [];
  let token: string | undefined;
  do {
    const r = (await cognito.send(
      new ListUsersCommand({ UserPoolId: userPoolId, AttributesToGet: ['email'], Limit: 60, PaginationToken: token }),
    )) as { Users?: Array<{ Username?: string; Attributes?: AttributeType[] }>; PaginationToken?: string };
    for (const u of r.Users ?? []) {
      const correo = atributo(u.Attributes, 'email')?.trim().toLowerCase();
      if (u.Username && (correo === undefined || !correosDemo.has(correo))) usuarios.push(u.Username);
    }
    token = r.PaginationToken;
  } while (token);
  return usuarios;
}

export interface ResumenResetAws extends ResumenSeed {
  borrados: number;
  usuariosBorrados: number;
}

/**
 * Restablece el estado inicial en AWS (Req. 4.11, `npm run reset:aws`).
 * 1. Valida la contraseña e inspecciona la procedencia de las Cuentas_Demo antes de borrar nada:
 *    un usuario con correo demo cuyo `sub` no tiene un registro demo coherente detiene el reset.
 * 2. Borra de Cognito los usuarios que no son Cuentas_Demo y crea las Cuentas_Demo que faltan.
 * 3. Borra de la tabla todo lo que no es del seed (cuentas registradas, reservas, asistencias,
 *    eventos nuevos) y reescribe los ítems del seed, con el contador del Tope_Registros en 0.
 *    Los Registros_Cuenta demo verificados se sobrescriben en su sitio, sin dejar de existir: si
 *    el reset se interrumpe, la siguiente ejecución sigue reconociendo esas cuentas.
 * 4. Fija las contraseñas. La tabla de PasateStack solo guarda datos de Pásate.
 */
export async function restablecerAws(deps: DependenciasSeedAws, o: OpcionesSeedAws): Promise<ResumenResetAws> {
  // Antes de borrar nada: una contraseña inválida dejaría la demo sin datos.
  validarContrasenaDemo(o.contrasena);
  const log = deps.log ?? (() => undefined);
  const datos = crearDatosDemo(o.ahora);
  const procedencia = await inspeccionarProcedencia(deps, datos.cuentas);
  const correosDemo = new Set(datos.cuentas.map((c) => normalizarCorreo(c.correo)));
  const noDemo = await listarUsuariosNoDemo(deps.cognito, deps.userPoolId, correosDemo);

  for (const usuario of noDemo) {
    await deps.cognito.send(new AdminDeleteUserCommand({ UserPoolId: deps.userPoolId, Username: usuario }));
  }
  const creadas = await crearUsuariosDemo(deps.cognito, deps.userPoolId, procedencia.faltantes);
  const items = mapearSubs(itemsDeDatos(datos), new Map([...procedencia.verificadas, ...creadas]));

  const delSeed = new Set(items.map(claveTexto));
  const ajenos = (await listarClaves(deps.doc, deps.tabla)).filter((c) => !delSeed.has(claveTexto(c)));
  await escribirLotes(
    deps.doc,
    deps.tabla,
    ajenos.map((Key) => ({ DeleteRequest: { Key } })),
  );
  // Todos los ítems sin condición: el contador del Tope_Registros vuelve a 0.
  await escribirLotes(
    deps.doc,
    deps.tabla,
    items.map((Item) => ({ PutRequest: { Item } })),
  );
  await fijarContrasenasDemo(deps.cognito, deps.userPoolId, datos.cuentas, o.contrasena);
  log(`Cuentas_Demo en Cognito: ${creadas.size} creadas, ${procedencia.verificadas.size} ya existían; contraseñas fijadas.`);
  return { ...resumen(datos, items), borrados: ajenos.length, usuariosBorrados: noDemo.length };
}
