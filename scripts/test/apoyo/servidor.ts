// Servidor local real para las pruebas HTTP de `scripts/test/`: `@hono/node-server` sobre
// `createApp` con RepositorioDynamo e Identidad_Local, contra DynamoDB Local.
//
// Cada llamada crea una tabla de nombre único, la siembra con el Demo_Seed (`sembrar`) usando una
// contraseña generada al vuelo (no se lee el `.env`) y escucha en `127.0.0.1` en un puerto libre.
// `cerrar()` detiene el servidor y borra la tabla.
//
// Requiere `npm run local:db`.
import { randomUUID } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import { expect } from 'vitest';
import { serve, type ServerType } from '@hono/node-server';
import { ListTablesCommand, type DynamoDBClient } from '@aws-sdk/client-dynamodb';
import type { DynamoDBDocumentClient } from '@aws-sdk/lib-dynamodb';
import { createApp } from '@pasate/api/app';
import { crearClienteDocumento } from '@pasate/api/config';
import { RepositorioDynamo } from '@pasate/api/dynamo';
import { crearIdentidadLocal } from '@pasate/api/identidadLocal';
import { crearLoggerJson } from '@pasate/api/log';
import { borrarTabla, crearTablaSiNoExiste } from '@pasate/api/tabla';
import { crearClienteLocal, endpointLocal } from '../../lib/local';
import { sembrar } from '../../lib/seed-local';

/** Origen configurado de la Pasate_Web; se envía como `Origin` en las solicitudes que modifican datos. */
export const ORIGEN_WEB = 'http://localhost:5173';
const ENV_LOCAL = { PASATE_ENTORNO: 'local', PASATE_IDENTIDAD: 'local' };

export interface OpcionesPedir {
  /** Por defecto GET sin cuerpo y POST con cuerpo. */
  metodo?: string;
  token?: string;
  cuerpo?: unknown;
}

export interface RespuestaPrueba {
  estado: number;
  cuerpo: Record<string, any>;
}

export interface ServidorPrueba {
  /** URL base del servidor, p. ej. `http://127.0.0.1:54321`. */
  base: string;
  tabla: string;
  doc: DynamoDBDocumentClient;
  pedir(ruta: string, init?: OpcionesPedir): Promise<RespuestaPrueba>;
  /** Inicia sesión en la Identidad_Local con la contraseña sembrada y devuelve el Token_Acceso. */
  iniciarSesion(correo: string): Promise<string>;
  cerrar(): Promise<void>;
}

function escuchar(app: ReturnType<typeof createApp>): Promise<{ servidor: ServerType; puerto: number }> {
  return new Promise((resolve, reject) => {
    const s = serve({ fetch: app.fetch, port: 0, hostname: '127.0.0.1' }, (info: AddressInfo) =>
      resolve({ servidor: s, puerto: info.port }),
    );
    s.once('error', reject);
  });
}

function detener(s: ServerType): Promise<void> {
  return new Promise((resolve) => {
    if ('closeAllConnections' in s) s.closeAllConnections();
    s.close(() => resolve());
  });
}

/** Levanta el servidor local sobre una tabla nueva `<prefijo>-<marca>`; si algo falla, limpia antes de relanzar. */
export async function levantarServidorPrueba(prefijo: string): Promise<ServidorPrueba> {
  const endpoint = endpointLocal();
  const tabla = `${prefijo}-${Date.now()}-${randomUUID().slice(0, 8)}`;
  // Contraseña generada al vuelo: no es un secreto y no se guarda en ningún archivo.
  const contrasena = `prueba-${randomUUID()}-1a`;
  const cliente: DynamoDBClient = crearClienteLocal(endpoint);
  let servidor: ServerType | undefined;
  let tablaCreada = false;

  const cerrar = async () => {
    if (servidor) await detener(servidor);
    if (tablaCreada) await borrarTabla(cliente, tabla).catch(() => undefined);
    cliente.destroy();
  };

  try {
    try {
      await cliente.send(new ListTablesCommand({ Limit: 1 }));
    } catch (e) {
      const detalle = e instanceof Error ? e.message || e.name : String(e);
      throw new Error(`DynamoDB Local no responde en ${endpoint} (${detalle}). Arráncalo con \`npm run local:db\`.`);
    }
    await crearTablaSiNoExiste(cliente, tabla);
    tablaCreada = true;
    const doc = crearClienteDocumento(cliente);
    await sembrar(doc, tabla, { ahora: new Date(), contrasena });

    const repo = new RepositorioDynamo(doc, tabla);
    const reloj = () => new Date();
    const identidad = crearIdentidadLocal({ credenciales: repo, reloj, env: ENV_LOCAL });
    const app = createApp({
      repo,
      identidad: identidad.resolver,
      rutasIdentidadLocal: identidad.rutas,
      reloj,
      log: crearLoggerJson(() => undefined),
      origenWeb: ORIGEN_WEB,
    });
    const r = await escuchar(app);
    servidor = r.servidor;
    const base = `http://127.0.0.1:${r.puerto}`;

    const pedir = async (ruta: string, init: OpcionesPedir = {}): Promise<RespuestaPrueba> => {
      const metodo = init.metodo ?? (init.cuerpo === undefined ? 'GET' : 'POST');
      const res = await fetch(`${base}${ruta}`, {
        method: metodo,
        headers: {
          ...(metodo === 'GET' ? {} : { origin: ORIGEN_WEB }),
          ...(init.cuerpo === undefined ? {} : { 'content-type': 'application/json' }),
          ...(init.token ? { authorization: `Bearer ${init.token}` } : {}),
        },
        ...(init.cuerpo === undefined ? {} : { body: JSON.stringify(init.cuerpo) }),
      });
      const texto = await res.text();
      return { estado: res.status, cuerpo: (texto === '' ? null : JSON.parse(texto)) as Record<string, any> };
    };

    const iniciarSesion = async (correo: string): Promise<string> => {
      const r = await pedir('/local/auth/login', { cuerpo: { correo, contrasena } });
      expect(r.estado, `login de ${correo}`).toBe(200);
      return r.cuerpo.token as string;
    };

    return { base, tabla, doc, pedir, iniciarSesion, cerrar };
  } catch (e) {
    await cerrar();
    throw e;
  }
}
