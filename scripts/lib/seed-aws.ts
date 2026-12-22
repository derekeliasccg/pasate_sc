// Demo_Seed y restablecimiento en AWS (Req. 4.4, 4.11): Cognito + DynamoDB de PasateStack.
//
// Cuentas_Demo en Cognito:
// - `AdminCreateUser` con `MessageAction: 'SUPPRESS'` (no se envía correo) y los atributos
//   `email`, `given_name`, `family_name` y `email_verified=true`. Si el correo ya existe
//   (`UsernameExistsException`), se continúa con esa cuenta.
// - `AdminSetUserPassword` permanente con `PASATE_DEMO_PASSWORD` (deja la cuenta CONFIRMED,
//   sin cambio de contraseña obligatorio).
// - `AdminGetUser` para leer el `sub` real, que sustituye a los `sub` deterministas del dataset.
//
// Ni `AdminCreateUser` ni `AdminSetUserPassword` disparan PostConfirmation: Cognito solo lo invoca
// con `ConfirmSignUp`, `AdminConfirmSignUp` y `ConfirmForgotPassword`, y el disparador de Pásate
// solo procesa `PostConfirmation_ConfirmSignUp`. Igual, si un correo demo se hubiera registrado
// antes por autoservicio (Registro_Cuenta de Estudiante creado por el disparador), el seed lo
// sobrescribe: escribe con `BatchWriteItem` `PutRequest`, que no lleva condición (nota de 9.1).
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
import type { DynamoDBDocumentClient } from '@aws-sdk/lib-dynamodb';
import type { ItemCredLocal } from '@pasate/api/items';
import type { RegistroCuenta } from '@pasate/core';
import { crearDatosDemo } from '../datos-demo';
import type { Enviador } from './aws';
import { validarContrasenaDemo } from './cli';
import {
  claveTexto,
  escribirLotes,
  itemsDeDatos,
  listarClaves,
  vaciarTabla,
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

/**
 * Crea (si faltan) las Cuentas_Demo en Cognito, fija su contraseña permanente y devuelve el mapa
 * `sub` del dataset → `sub` real de Cognito. Nunca imprime la contraseña.
 */
export async function asegurarUsuariosDemo(
  cognito: Enviador,
  userPoolId: string,
  cuentas: readonly RegistroCuenta[],
  contrasena: string,
  log: (linea: string) => void = () => undefined,
): Promise<Map<string, string>> {
  const mapa = new Map<string, string>();
  let creadas = 0;
  for (const c of cuentas) {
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
      creadas++;
    } catch (e) {
      if (nombreError(e) !== 'UsernameExistsException') throw e;
    }
    await cognito.send(
      new AdminSetUserPasswordCommand({ UserPoolId: userPoolId, Username: c.correo, Password: contrasena, Permanent: true }),
    );
    const usuario = (await cognito.send(new AdminGetUserCommand({ UserPoolId: userPoolId, Username: c.correo }))) as {
      UserAttributes?: AttributeType[];
    };
    const sub = atributo(usuario.UserAttributes, 'sub');
    if (!sub) throw new Error(`Cognito no devolvió el sub de la Cuenta_Demo ${c.sub}.`);
    mapa.set(c.sub, sub);
  }
  log(`Cuentas_Demo en Cognito: ${creadas} creadas, ${cuentas.length - creadas} ya existían; contraseñas fijadas.`);
  return mapa;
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

/**
 * Escribe el Demo_Seed en AWS (`npm run seed:aws`). Idempotente: con las mismas cuentas de
 * Cognito, reescribe los mismos ítems con su estado inicial y no borra nada. Si la tabla tiene
 * ítems que no son del seed (cuentas registradas, reservas o eventos nuevos), se detiene antes
 * de escribir en DynamoDB y pide `npm run reset:aws`.
 */
export async function sembrarAws(deps: DependenciasSeedAws, o: OpcionesSeedAws): Promise<ResumenSeed> {
  validarContrasenaDemo(o.contrasena);
  const log = deps.log ?? (() => undefined);
  const datos = crearDatosDemo(o.ahora);
  const mapa = await asegurarUsuariosDemo(deps.cognito, deps.userPoolId, datos.cuentas, o.contrasena, log);
  const items = mapearSubs(itemsDeDatos(datos), mapa);

  const delSeed = new Set(items.map(claveTexto));
  const ajenos = (await listarClaves(deps.doc, deps.tabla)).filter((c) => !delSeed.has(claveTexto(c)));
  if (ajenos.length > 0) {
    throw new Error(
      `La tabla ${deps.tabla} tiene ${ajenos.length} ítems que no son del seed (reservas, eventos o cuentas nuevas). ` +
        'Para volver al estado inicial usa `npm run reset:aws`.',
    );
  }
  await escribirLotes(
    deps.doc,
    deps.tabla,
    items.map((Item) => ({ PutRequest: { Item } })),
  );
  return {
    clubes: datos.clubes.length,
    cuentas: datos.cuentas.length,
    eventos: datos.eventos.length,
    reservas: datos.reservas.length,
    items: items.length,
  };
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
 * Restablece el estado inicial en AWS (Req. 4.11, `npm run reset:aws`): borra de Cognito los
 * usuarios que no son Cuentas_Demo, vacía la tabla (cuentas registradas, Registros_Cuenta,
 * reservas, asistencias, eventos y contador) y vuelve a sembrar. La tabla de PasateStack solo
 * guarda datos de Pásate.
 */
export async function restablecerAws(deps: DependenciasSeedAws, o: OpcionesSeedAws): Promise<ResumenResetAws> {
  // Antes de borrar nada: una contraseña inválida dejaría la demo sin datos.
  validarContrasenaDemo(o.contrasena);
  const correosDemo = new Set(crearDatosDemo(o.ahora).cuentas.map((c) => c.correo.toLowerCase()));
  const noDemo = await listarUsuariosNoDemo(deps.cognito, deps.userPoolId, correosDemo);
  for (const usuario of noDemo) {
    await deps.cognito.send(new AdminDeleteUserCommand({ UserPoolId: deps.userPoolId, Username: usuario }));
  }
  const borrados = await vaciarTabla(deps.doc, deps.tabla);
  const resumen = await sembrarAws(deps, o);
  return { ...resumen, borrados, usuariosBorrados: noDemo.length };
}
