// Prueba_Humo completa sin AWS: la app Hono real (`createApp` + RepositorioDynamo sobre DynamoDB
// Local), el Cognito simulado con SRP y el seed/reset de AWS. El `fetch` de la prueba entrega cada
// solicitud a `app.request`, sin red; la identidad toma el `sub` del token que emite el Cognito
// simulado, como haría el autorizador JWT. Requiere `npm run local:db`.
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { ScanCommand, type DynamoDBDocumentClient } from '@aws-sdk/lib-dynamodb';
import { createApp } from '@pasate/api/app';
import { crearClienteDocumento } from '@pasate/api/config';
import { RepositorioDynamo } from '@pasate/api/dynamo';
import { borrarTabla, crearTablaSiNoExiste } from '@pasate/api/tabla';
import { ID_EVENTO } from '../datos-demo';
import { codigoSalida, ejecutarHumo, PASO_CONTRASENA, type FetchHumo } from '../lib/humo';
import { crearClienteLocal, endpointLocal } from '../lib/local';
import { restablecerAws, sembrarAws, type DependenciasSeedAws } from '../lib/seed-aws';
import { iniciarSesionSrp } from '../lib/srp';
import { CognitoFalso } from './apoyo/cognitoFalso';

const tabla = `PasateHumoPrueba-${Date.now()}-${randomUUID().slice(0, 8)}`;
const POOL = 'us-east-1_HumoPrueba1';
const CLIENTE = 'clientehumo';
const CONTRASENA = `prueba-${randomUUID()}-1a`;
const SALIDAS = { apiUrl: 'https://abc123def4.execute-api.us-east-1.amazonaws.com', webUrl: 'https://main.d1a2b3c4d5e6f7.amplifyapp.com' };

let cliente: DynamoDBClient;
let doc: DynamoDBDocumentClient;
const cognito = new CognitoFalso(POOL, CLIENTE);
const deps = (): DependenciasSeedAws => ({ cognito, doc, userPoolId: POOL, tabla });

beforeAll(async () => {
  cliente = crearClienteLocal(endpointLocal());
  await crearTablaSiNoExiste(cliente, tabla);
  doc = crearClienteDocumento(cliente);
  await sembrarAws(deps(), { ahora: new Date(), contrasena: CONTRASENA });
});
afterAll(async () => {
  if (cliente) {
    await borrarTabla(cliente, tabla).catch(() => undefined);
    cliente.destroy();
  }
});

async function contarEntidades(): Promise<Record<string, number>> {
  const cuenta: Record<string, number> = {};
  let inicio: Record<string, unknown> | undefined;
  do {
    const r = await doc.send(new ScanCommand({ TableName: tabla, ConsistentRead: true, ExclusiveStartKey: inicio }));
    for (const i of r.Items ?? []) cuenta[String(i.entidad)] = (cuenta[String(i.entidad)] ?? 0) + 1;
    inicio = r.LastEvaluatedKey;
  } while (inicio);
  return cuenta;
}

describe('Prueba_Humo contra la API real con Cognito simulado', () => {
  it(
    'R21.4 R21.1 R21.6 inicia sesión con SRP, reserva, verifica los conteos, mide el p95 de 50 reservas y restablece al final',
    async () => {
      const inicial = await contarEntidades();
      cognito.registrar('registrada.antes@ug.demo.test', 'otra-clave-2026');

      const app = createApp({
        repo: new RepositorioDynamo(doc, tabla),
        identidad: async (c) => /^Bearer token-(.+)$/.exec(c.req.header('authorization') ?? '')?.[1] ?? null,
        reloj: () => new Date(),
        log: () => undefined,
        origenWeb: SALIDAS.webUrl,
        corsEnApp: false,
      });
      const solicitudes: string[] = [];
      const fetch: FetchHumo = async (url, init) => {
        solicitudes.push(`${init.method} ${new URL(url).pathname}`);
        return app.request(url, init);
      };
      let reseteos = 0;
      const lineas: string[] = [];

      const r = await ejecutarHumo({
        salidas: SALIDAS,
        contrasena: CONTRASENA,
        iniciarSesion: (correo, clave) => iniciarSesionSrp(cognito, { userPoolId: POOL, clientId: CLIENTE, correo, contrasena: clave }),
        fetch,
        restablecer: async () => {
          reseteos++;
          await restablecerAws(deps(), { ahora: new Date(), contrasena: CONTRASENA });
        },
        log: (l) => lineas.push(l),
      });

      expect(r, lineas.join('\n')).toMatchObject({ ok: true });
      expect(codigoSalida(r)).toBe(0);
      expect(r.p95Ms).toBeGreaterThan(0);
      expect(r.p95Ms).toBeLessThan(1000);
      expect(reseteos).toBe(1);

      // 1 reserva del evento demo + 1 de calentamiento + 50 medidas, sobre 51 eventos temporales.
      expect(solicitudes.filter((s) => s === `POST /eventos/${ID_EVENTO.espolInvitadasUg}/reservas`)).toHaveLength(1);
      expect(solicitudes.filter((s) => s === 'POST /eventos')).toHaveLength(51);
      expect(solicitudes.filter((s) => /^POST \/eventos\/.+\/reservas$/.test(s))).toHaveLength(52);
      expect(lineas.map((l) => l.split(/\s+/)[0])).not.toContain('FALLO');
      expect(lineas.join('\n')).not.toContain('token-');
      expect(lineas.join('\n')).not.toContain(CONTRASENA);

      // El reset final deja el estado del seed: sin eventos temporales, reservas nuevas ni usuarios no demo.
      expect(await contarEntidades()).toEqual(inicial);
      expect([...cognito.usuarios.values()].some((u) => u.correo === 'registrada.antes@ug.demo.test')).toBe(false);
    },
    120_000,
  );

  it('R21.5 R4.4 con una contraseña con espacios falla al principio y el reset final no borra nada', async () => {
    const mala = `${CONTRASENA} `;
    const inicial = await contarEntidades();
    const llamadas = cognito.llamadas.length;
    const usuarios = cognito.usuarios.size;
    let solicitudes = 0;
    const r = await ejecutarHumo({
      salidas: SALIDAS,
      contrasena: mala,
      iniciarSesion: (correo, clave) => iniciarSesionSrp(cognito, { userPoolId: POOL, clientId: CLIENTE, correo, contrasena: clave }),
      fetch: async () => {
        solicitudes++;
        return { status: 500, text: async () => '{}' };
      },
      restablecer: async () => {
        await restablecerAws(deps(), { ahora: new Date(), contrasena: mala });
      },
      log: () => undefined,
    });

    expect(r).toMatchObject({ ok: false, pasoFallido: PASO_CONTRASENA });
    expect(codigoSalida(r)).toBe(1);
    expect(solicitudes).toBe(0);
    expect(cognito.llamadas.length).toBe(llamadas);
    expect(cognito.usuarios.size).toBe(usuarios);
    expect(await contarEntidades()).toEqual(inicial);
  });
});
