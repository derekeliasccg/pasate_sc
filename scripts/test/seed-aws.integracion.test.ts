// Seed y reset de AWS contra DynamoDB Local con un Cognito simulado (sin red ni AWS).
// Requiere `npm run local:db`.
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { PutCommand, ScanCommand, type DynamoDBDocumentClient } from '@aws-sdk/lib-dynamodb';
import { crearClienteDocumento } from '@pasate/api/config';
import { RepositorioDynamo } from '@pasate/api/dynamo';
import { contadorRegistrosAItem, cuentaAItem } from '@pasate/api/items';
import { borrarTabla, crearTablaSiNoExiste } from '@pasate/api/tabla';
import type { Evento } from '@pasate/core';
import { crearDatosDemo, ID_CUENTA, ID_EVENTO } from '../datos-demo';
import { crearClienteLocal, endpointLocal } from '../lib/local';
import { restablecerAws, sembrarAws, type DependenciasSeedAws } from '../lib/seed-aws';
import { CognitoFalso } from './apoyo/cognitoFalso';

const tabla = `PasateSeedAwsPrueba-${Date.now()}-${randomUUID().slice(0, 8)}`;
const POOL = 'us-east-1_SeedAws1';
const AHORA = new Date('2026-12-15T17:30:00.000Z');
const CONTRASENA = `prueba-${randomUUID()}-1a`;
const datos = crearDatosDemo(AHORA);

let cliente: DynamoDBClient;
let doc: DynamoDBDocumentClient;
const cognito = new CognitoFalso(POOL, 'cliente');
const deps = (): DependenciasSeedAws => ({ cognito, doc, userPoolId: POOL, tabla });

type ItemTabla = Record<string, unknown> & { PK: string; SK: string };
async function estado(): Promise<ItemTabla[]> {
  const items: ItemTabla[] = [];
  let inicio: Record<string, unknown> | undefined;
  do {
    const r = await doc.send(new ScanCommand({ TableName: tabla, ConsistentRead: true, ExclusiveStartKey: inicio }));
    items.push(...((r.Items ?? []) as ItemTabla[]));
    inicio = r.LastEvaluatedKey;
  } while (inicio);
  return items.sort((a, b) => `${a.PK}|${a.SK}`.localeCompare(`${b.PK}|${b.SK}`));
}
const subDe = (correo: string) => [...cognito.usuarios.values()].find((u) => u.correo === correo)?.sub;

beforeAll(async () => {
  cliente = crearClienteLocal(endpointLocal());
  await crearTablaSiNoExiste(cliente, tabla);
  doc = crearClienteDocumento(cliente);
});
afterAll(async () => {
  if (cliente) {
    await borrarTabla(cliente, tabla).catch(() => undefined);
    cliente.destroy();
  }
});

describe('seed y reset de AWS (Cognito simulado + DynamoDB Local)', () => {
  let inicial: ItemTabla[];

  it('R4.4 el seed usa los sub de Cognito, no escribe LOCALAUTH# ni la contraseña', async () => {
    const r = await sembrarAws(deps(), { ahora: AHORA, contrasena: CONTRASENA });
    inicial = await estado();
    expect(inicial).toHaveLength(r.items);
    expect(inicial.some((i) => i.PK.startsWith('LOCALAUTH#'))).toBe(false);
    expect(JSON.stringify(inicial)).not.toContain(CONTRASENA);

    const subLucia = subDe('lucia.mendoza@ug.demo.test');
    expect(inicial.find((i) => i.PK === `USER#${subLucia}`)).toMatchObject({ rol: 'ESTUDIANTE', universidad: 'UG', sub: subLucia });
    const subDiego = subDe('diego.alvarado@ug.demo.test');
    expect(inicial.find((i) => i.SK === `RES#${subDiego}` && i.PK === `EVENT#${ID_EVENTO.espolInvitadasUg}`)).toMatchObject({
      GSI2PK: `USER#${subDiego}`,
      sub: subDiego,
    });
    for (const c of datos.cuentas) expect(inicial.some((i) => i.PK === `USER#${c.sub}`)).toBe(false);
  });

  it('R4.11 volver a sembrar es idempotente (mismas cuentas de Cognito, mismos ítems)', async () => {
    await sembrarAws(deps(), { ahora: AHORA, contrasena: CONTRASENA });
    expect(await estado()).toEqual(inicial);
    expect(cognito.usuarios.size).toBe(datos.cuentas.length);
  });

  it('R2.13 volver a sembrar no baja el contador del Tope_Registros', async () => {
    await doc.send(new PutCommand({ TableName: tabla, Item: contadorRegistrosAItem(4) }));
    await sembrarAws(deps(), { ahora: AHORA, contrasena: CONTRASENA });
    expect((await estado()).find((i) => i.PK === 'COUNTER#REGISTROS')).toMatchObject({ valor: 4 });
    await doc.send(new PutCommand({ TableName: tabla, Item: contadorRegistrosAItem(0) }));
  });

  it('R4.4 sobrescribe un Registro_Cuenta de Estudiante que ocupaba el sub de una Cuenta_Demo', async () => {
    const sub = subDe('valeria.ortiz@espol.demo.test') as string;
    const org = inicial.find((i) => i.PK === `USER#${sub}`);
    await doc.send(
      new PutCommand({
        TableName: tabla,
        Item: cuentaAItem({
          sub,
          universidad: 'ESPOL',
          rol: 'ESTUDIANTE',
          correo: 'valeria.ortiz@espol.demo.test',
          nombre: 'Valeria',
          apellido: 'Ortiz',
          intereses: [],
          esDemo: false,
          creadoPorRegistro: true,
        }),
      }),
    );
    await sembrarAws(deps(), { ahora: AHORA, contrasena: CONTRASENA });
    expect((await estado()).find((i) => i.PK === `USER#${sub}`)).toEqual(org);
  });

  it('R4.11 el reset borra solo los usuarios no demo de Cognito, vacía la tabla y vuelve a sembrar', async () => {
    const registrado = cognito.registrar('nueva.persona@ucsg.demo.test', 'otra-clave-2026');
    await doc.send(
      new PutCommand({
        TableName: tabla,
        Item: cuentaAItem({
          sub: registrado.sub,
          universidad: 'UCSG',
          rol: 'ESTUDIANTE',
          correo: registrado.correo,
          nombre: 'Nueva',
          apellido: 'Persona',
          intereses: [],
          esDemo: false,
          creadoPorRegistro: true,
        }),
      }),
    );
    const repo = new RepositorioDynamo(doc, tabla);
    const demo = datos.eventos.find((e) => e.id === ID_EVENTO.ugPublicoGeneral) as Evento;
    await repo.crearEvento({ ...demo, id: `nuevo-${randomUUID()}`, esDemo: false });
    expect(await repo.reservar(demo, { sub: registrado.sub, universidad: 'UCSG', rol: 'ESTUDIANTE' }, 'EXTERNA', AHORA)).toMatchObject({ ok: true });

    // Con datos ajenos, el seed se detiene y pide el reset de AWS.
    const modificado = await estado();
    await expect(sembrarAws(deps(), { ahora: AHORA, contrasena: CONTRASENA })).rejects.toThrow(/reset:aws/);
    expect(await estado()).toEqual(modificado);

    const subsDemo = datos.cuentas.map((c) => subDe(c.correo));
    const r = await restablecerAws(deps(), { ahora: AHORA, contrasena: CONTRASENA });
    expect(r.usuariosBorrados).toBe(1);
    expect(r.borrados).toBe(modificado.length);
    expect(cognito.usuarios.has(registrado.sub)).toBe(false);
    expect(datos.cuentas.map((c) => subDe(c.correo))).toEqual(subsDemo);
    expect(await estado()).toEqual(inicial);
    expect(subDe(datos.cuentas.find((c) => c.sub === ID_CUENTA.estUcsg1)?.correo ?? '')).toBeDefined();
  });

  it('R4.4 una contraseña inválida se rechaza antes de tocar Cognito o la tabla', async () => {
    const antes = cognito.llamadas.length;
    await expect(restablecerAws(deps(), { ahora: AHORA, contrasena: 'corta' })).rejects.toThrow(/10 caracteres/);
    expect(cognito.llamadas.length).toBe(antes);
    expect(await estado()).toEqual(inicial);
  });
});
