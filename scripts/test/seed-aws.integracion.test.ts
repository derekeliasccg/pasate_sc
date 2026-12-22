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
import { CORREOS_CUENTAS_DEMO, registroDesdeAutoRegistro, type Evento, type RegistroCuenta } from '@pasate/core';
import { crearDatosDemo, ID_CUENTA, ID_EVENTO } from '../datos-demo';
import { crearClienteLocal, endpointLocal } from '../lib/local';
import { ColisionCuentaDemo, restablecerAws, sembrarAws, type DependenciasSeedAws } from '../lib/seed-aws';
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
const CORREO_ORG = CORREOS_CUENTAS_DEMO.orgEspol;

/** Registro_Cuenta que crearía la post-confirmación para un auto-registro con ese correo. */
function estudianteRegistrado(sub: string, correo: string): RegistroCuenta {
  return { ...registroDesdeAutoRegistro(sub, correo, 'Intrusa', 'Registrada') };
}

/** `true` si todas las llamadas a Cognito son de solo lectura. */
const LECTURAS = new Set(['AdminGetUserCommand', 'ListUsersCommand']);
const soloLecturas = (llamadas: ReadonlyArray<{ comando: string }>) => llamadas.every((l) => LECTURAS.has(l.comando));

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

  it('R4.4 si el sub de una organizadora tiene un Registro_Cuenta de auto-registro, seed y reset abortan sin escribir', async () => {
    const sub = subDe(CORREO_ORG) as string;
    const org = inicial.find((i) => i.PK === `USER#${sub}`);
    await doc.send(new PutCommand({ TableName: tabla, Item: cuentaAItem(estudianteRegistrado(sub, CORREO_ORG)) }));
    const antes = await estado();
    const contrasenaAntes = cognito.usuarios.get(sub)?.contrasena;

    const desde = cognito.llamadas.length;
    await expect(sembrarAws(deps(), { ahora: AHORA, contrasena: CONTRASENA })).rejects.toThrow(ColisionCuentaDemo);
    await expect(restablecerAws(deps(), { ahora: AHORA, contrasena: CONTRASENA })).rejects.toThrow(/no se modificó nada/i);
    expect(soloLecturas(cognito.llamadas.slice(desde))).toBe(true);
    expect(await estado()).toEqual(antes);
    expect(cognito.usuarios.get(sub)?.contrasena).toBe(contrasenaAntes);
    expect(antes.find((i) => i.PK === `USER#${sub}`)).toMatchObject({ rol: 'ESTUDIANTE' });

    // Vuelve al estado coherente para las pruebas siguientes.
    await doc.send(new PutCommand({ TableName: tabla, Item: org }));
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

    // Con datos ajenos (una reserva y un evento nuevos), el seed se detiene y pide el reset de AWS
    // sin crear usuarios ni cambiar contraseñas: solo hizo lecturas.
    const modificado = await estado();
    const desde = cognito.llamadas.length;
    const usuariosAntes = structuredClone([...cognito.usuarios.values()]);
    await expect(sembrarAws(deps(), { ahora: AHORA, contrasena: `${CONTRASENA}-otra` })).rejects.toThrow(/reset:aws/);
    expect(soloLecturas(cognito.llamadas.slice(desde))).toBe(true);
    expect([...cognito.usuarios.values()]).toEqual(usuariosAntes);
    expect(await estado()).toEqual(modificado);

    const subsDemo = datos.cuentas.map((c) => subDe(c.correo));
    const r = await restablecerAws(deps(), { ahora: AHORA, contrasena: CONTRASENA });
    expect(r.usuariosBorrados).toBe(1);
    // La cuenta registrada, el evento nuevo y su reserva; el evento demo se sobrescribe en su sitio.
    expect(r.borrados).toBe(modificado.length - inicial.length);
    expect(r.borrados).toBe(3);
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

  it.each([`interior ${CONTRASENA}`, ` ${CONTRASENA}`, `${CONTRASENA} `, `${CONTRASENA}\t`, `${CONTRASENA}\u00a0x`])(
    'R4.4 una contraseña con espacios (%j) se rechaza en seed y reset sin ninguna llamada a Cognito ni escritura',
    async (mala) => {
      const antes = cognito.llamadas.length;
      const usuarios = structuredClone([...cognito.usuarios.values()]);
      await expect(sembrarAws(deps(), { ahora: AHORA, contrasena: mala })).rejects.toThrow(/espacios/);
      await expect(restablecerAws(deps(), { ahora: AHORA, contrasena: mala })).rejects.toThrow(/espacios/);
      expect(cognito.llamadas.length).toBe(antes);
      expect([...cognito.usuarios.values()]).toEqual(usuarios);
      expect(await estado()).toEqual(inicial);
    },
  );
});

describe('colisión de correo demo antes de la primera carga (Cognito simulado + DynamoDB Local)', () => {
  // Pool y tabla propios: una estudiante se registró por autoservicio con el correo de la
  // organizadora de ESPOL antes del primer seed, y la post-confirmación creó su Registro_Cuenta.
  const tablaColision = `${tabla}-colision`;
  const pool = 'us-east-1_SeedAws2';
  const cognitoColision = new CognitoFalso(pool, 'cliente');
  const depsColision = (): DependenciasSeedAws => ({ cognito: cognitoColision, doc, userPoolId: pool, tabla: tablaColision });
  let intruso: { sub: string };

  beforeAll(async () => {
    await crearTablaSiNoExiste(cliente, tablaColision);
    intruso = cognitoColision.registrar(CORREO_ORG, 'clave-de-la-intrusa-1');
    await doc.send(new PutCommand({ TableName: tablaColision, Item: cuentaAItem(estudianteRegistrado(intruso.sub, CORREO_ORG)) }));
  });
  afterAll(async () => {
    await borrarTabla(cliente, tablaColision).catch(() => undefined);
  });

  async function itemsColision(): Promise<Record<string, unknown>[]> {
    const r = await doc.send(new ScanCommand({ TableName: tablaColision, ConsistentRead: true }));
    return r.Items ?? [];
  }

  it('R4.4 el seed aborta sin crear usuarios, sin cambiar contraseñas y sin escribir la tabla', async () => {
    const antes = await itemsColision();
    await expect(sembrarAws(depsColision(), { ahora: AHORA, contrasena: CONTRASENA })).rejects.toThrow(ColisionCuentaDemo);
    expect(soloLecturas(cognitoColision.llamadas)).toBe(true);
    expect(cognitoColision.usuarios.size).toBe(1);
    expect(cognitoColision.usuarios.get(intruso.sub)?.contrasena).toBe('clave-de-la-intrusa-1');
    expect(await itemsColision()).toEqual(antes);
  });

  it('R4.11 el reset aborta antes de borrar usuarios o ítems', async () => {
    const antes = await itemsColision();
    const desde = cognitoColision.llamadas.length;
    await expect(restablecerAws(depsColision(), { ahora: AHORA, contrasena: CONTRASENA })).rejects.toThrow(
      /demo-org-espol.*auto-registro/,
    );
    expect(soloLecturas(cognitoColision.llamadas.slice(desde))).toBe(true);
    expect(cognitoColision.usuarios.has(intruso.sub)).toBe(true);
    expect(await itemsColision()).toEqual(antes);
  });

  it('R4.4 ese sub nunca obtiene el Rol ORGANIZADOR, y tras borrar el usuario el seed crea la organizadora con otro sub', async () => {
    expect((await itemsColision()).find((i) => i.PK === `USER#${intruso.sub}`)).toMatchObject({ rol: 'ESTUDIANTE' });

    // Resolución manual: se revisa y borra el usuario en Cognito. Su Registro_Cuenta queda como
    // ítem ajeno: el seed se detiene sin crear ninguna Cuenta_Demo, y el reset lo borra.
    cognitoColision.usuarios.delete(intruso.sub);
    const desde = cognitoColision.llamadas.length;
    await expect(sembrarAws(depsColision(), { ahora: AHORA, contrasena: CONTRASENA })).rejects.toThrow(/reset:aws/);
    expect(soloLecturas(cognitoColision.llamadas.slice(desde))).toBe(true);
    expect(cognitoColision.usuarios.size).toBe(0);
    await restablecerAws(depsColision(), { ahora: AHORA, contrasena: CONTRASENA });

    const items = await itemsColision();
    expect(items.some((i) => i.PK === `USER#${intruso.sub}`)).toBe(false);
    const nueva = [...cognitoColision.usuarios.values()].find((u) => u.correo === CORREO_ORG);
    expect(nueva?.sub).not.toBe(intruso.sub);
    expect(items.find((i) => i.PK === `USER#${nueva?.sub}`)).toMatchObject({ rol: 'ORGANIZADOR', esDemo: true, creadoPorRegistro: false });
  });
});
