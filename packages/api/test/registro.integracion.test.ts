// Registro de la Identidad_Local y `PUT /yo/perfil` contra DynamoDB Local (Req. 2.6, 2.13, 3.5,
// 17.3). Requiere `npm run local:db`. Usa `RepositorioDynamo` sobre una tabla temporal; no habla con AWS.
// Las solicitudes simultáneas se lanzan con `Promise.all` sobre la app: sus escrituras en DynamoDB
// Local se intercalan, así que la atomicidad la dan las condiciones de DynamoDB, no el proceso.
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { DeleteCommand, GetCommand, PutCommand, ScanCommand, type DynamoDBDocumentClient } from '@aws-sdk/lib-dynamodb';
import type { RegistroCuenta } from '@pasate/core';
import { createApp } from '../src/app';
import { crearIdentidadLocal, ESTADO_TOPE_REGISTROS } from '../src/identidad/local';
import { crearClienteDocumento, crearClienteDynamo, type ConfigDynamo } from '../src/repositorio/config';
import { RepositorioDynamo } from '../src/repositorio/dynamo';
import { clave, contadorRegistrosAItem, cuentaAItem } from '../src/repositorio/items';
import { borrarTabla, crearTablaSiNoExiste } from '../src/repositorio/tabla';
import { endpointDynamoPruebas } from './apoyo/dynamoLocal';

const config: ConfigDynamo = {
  region: 'us-east-1',
  endpoint: endpointDynamoPruebas(),
  tabla: `PasateRegistro-${Date.now()}-${randomUUID().slice(0, 8)}`,
};
const ENV_LOCAL = { PASATE_ENTORNO: 'local', PASATE_IDENTIDAD: 'local' };
const TOPE = 50;

let cliente: DynamoDBClient;
let doc: DynamoDBDocumentClient;
let repo: RepositorioDynamo;
let app: ReturnType<typeof createApp>;

const formulario = (correo: string) => ({
  correo,
  contrasena: 'claveprueba1',
  nombre: 'Ana',
  apellido: 'Ficticia',
  carrera: 'Ingeniería en Datos',
  semestre: 3,
});

const registrar = (cuerpo: unknown) =>
  app.request('/local/auth/registro', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(cuerpo) });

async function codigoDe(res: Response): Promise<string> {
  if (res.status === 201) return 'CREADA';
  return ((await res.json()) as { codigo: string }).codigo;
}

async function leerContador(): Promise<number | undefined> {
  const r = await doc.send(new GetCommand({ TableName: config.tabla, Key: clave.contadorRegistros(), ConsistentRead: true }));
  return r.Item?.valor as number | undefined;
}

async function itemsConPrefijo(prefijo: string) {
  const r = await doc.send(
    new ScanCommand({
      TableName: config.tabla,
      ConsistentRead: true,
      FilterExpression: 'begins_with(PK, :p)',
      ExpressionAttributeValues: { ':p': prefijo },
    }),
  );
  return r.Items ?? [];
}

beforeAll(async () => {
  cliente = crearClienteDynamo(config, { maxAttempts: 1 });
  await crearTablaSiNoExiste(cliente, config.tabla);
  doc = crearClienteDocumento(cliente);
  repo = new RepositorioDynamo(doc, config.tabla);
  const reloj = () => new Date();
  const identidad = crearIdentidadLocal({ credenciales: repo, reloj, env: ENV_LOCAL, topeRegistros: TOPE });
  app = createApp({ repo, identidad: identidad.resolver, rutasIdentidadLocal: identidad.rutas, reloj, log: () => undefined, origenWeb: 'http://localhost:5173' });
});

beforeEach(async () => {
  await doc.send(new DeleteCommand({ TableName: config.tabla, Key: clave.contadorRegistros() }));
});

afterAll(async () => {
  if (cliente) {
    await borrarTabla(cliente, config.tabla).catch(() => undefined);
    cliente.destroy();
  }
});

describe('POST /local/auth/registro contra DynamoDB Local', () => {
  it('R2.1 R2.12 R17.3 crea LOCALAUTH# y USER# con Rol ESTUDIANTE, consume una plaza y el token abre /yo', async () => {
    const res = await registrar(formulario('Dynamo.Uno@ESPOL.demo.test'));
    expect(res.status).toBe(201);
    const { token } = (await res.json()) as { token: string };
    const yo = await app.request('/yo', { headers: { authorization: `Bearer ${token}` } });
    expect(await yo.json()).toMatchObject({ universidad: 'ESPOL', rol: 'ESTUDIANTE', perfil: { carrera: 'Ingeniería en Datos', semestre: 3 } });

    const [cred] = await itemsConPrefijo('LOCALAUTH#dynamo.uno@espol.demo.test');
    expect(cred).toMatchObject({ entidad: 'CRED_LOCAL', esDemo: false });
    expect(JSON.stringify(cred)).not.toContain('claveprueba1');
    expect(await leerContador()).toBe(1);
  });

  it('R2.13 con una sola plaza, dos registros simultáneos: uno 201 y otro TOPE_REGISTROS, y el contador queda en el tope', async () => {
    await doc.send(new PutCommand({ TableName: config.tabla, Item: contadorRegistrosAItem(TOPE - 1) }));
    const respuestas = await Promise.all([registrar(formulario('carrera.a@ug.demo.test')), registrar(formulario('carrera.b@ucsg.demo.test'))]);
    expect(respuestas.map((r) => r.status).sort()).toEqual([201, ESTADO_TOPE_REGISTROS].sort());
    expect((await Promise.all(respuestas.map(codigoDe))).sort()).toEqual(['CREADA', 'TOPE_REGISTROS']);
    expect(await leerContador()).toBe(TOPE);
    const creds = [
      ...(await itemsConPrefijo('LOCALAUTH#carrera.a@')),
      ...(await itemsConPrefijo('LOCALAUTH#carrera.b@')),
    ];
    expect(creds).toHaveLength(1);
  });

  it('R2.6 el mismo correo registrado a la vez crea una sola Cuenta; las demás reciben CORREO_EXISTENTE', async () => {
    const correo = `duplicado.${randomUUID().slice(0, 8)}@ug.demo.test`;
    const respuestas = await Promise.all(Array.from({ length: 4 }, () => registrar(formulario(correo))));
    const codigos = await Promise.all(respuestas.map(codigoDe));
    expect(codigos.filter((c) => c === 'CREADA')).toHaveLength(1);
    expect(codigos.filter((c) => c === 'CORREO_EXISTENTE')).toHaveLength(3);
    const creds = await itemsConPrefijo(`LOCALAUTH#${correo}`);
    expect(creds).toHaveLength(1);
    const cuentas = (await itemsConPrefijo('USER#')).filter((c) => c.correo === correo);
    expect(cuentas).toHaveLength(1);
    expect(cuentas[0]?.sub).toBe(creds[0]?.sub);
  });

  it('R2.6 registrarCuentaLocal no pisa un Registro_Cuenta existente con el mismo sub ni deja una credencial huérfana', async () => {
    const sub = randomUUID();
    const organizador: RegistroCuenta = {
      sub,
      correo: 'org.dynamo@espol.demo.test',
      nombre: 'Org',
      apellido: 'Dynamo',
      universidad: 'ESPOL',
      rol: 'ORGANIZADOR',
      clubId: 'club-x',
      intereses: [],
      esDemo: true,
      creadoPorRegistro: false,
    };
    await doc.send(new PutCommand({ TableName: config.tabla, Item: cuentaAItem(organizador) }));
    const intruso = { ...organizador, rol: 'ESTUDIANTE' as const, correo: 'intruso@ug.demo.test', universidad: 'UG' as const };
    delete (intruso as Partial<RegistroCuenta>).clubId;
    await expect(repo.registrarCuentaLocal('intruso@ug.demo.test', { sub, hash: 'aGFzaA==', sal: 'c2Fs' }, intruso)).rejects.toThrow();
    const r = await doc.send(new GetCommand({ TableName: config.tabla, Key: clave.cuenta(sub), ConsistentRead: true }));
    expect(r.Item).toEqual(cuentaAItem(organizador));
    expect(await itemsConPrefijo('LOCALAUTH#intruso@')).toHaveLength(0);
  });
});

describe('PUT /yo/perfil contra DynamoDB Local', () => {
  it('R3.5 R3.6 guarda carrera y semestre con UpdateItem y deja intactos correo, universidad, rol y club', async () => {
    const res = await registrar(formulario('perfil.dynamo@ucsg.demo.test'));
    const { token } = (await res.json()) as { token: string };
    const put = await app.request('/yo/perfil', {
      method: 'PUT',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
      body: JSON.stringify({ carrera: 'Arquitectura', semestre: 9, universidad: 'ESPOL', rol: 'ORGANIZADOR', clubId: 'club-x', correo: 'x@ug.demo.test' }),
    });
    expect(put.status).toBe(200);
    const [cuenta] = (await itemsConPrefijo('USER#')).filter((c) => c.correo === 'perfil.dynamo@ucsg.demo.test');
    expect(cuenta).toMatchObject({ carrera: 'Arquitectura', semestre: 9, universidad: 'UCSG', rol: 'ESTUDIANTE', creadoPorRegistro: true });
    expect(cuenta).not.toHaveProperty('clubId');
  });

  it('R3.5 guarda nombre, apellido, intereses y presentación; listas y textos vacíos se guardan vacíos', async () => {
    const res = await registrar(formulario('mi.perfil.dynamo@ug.demo.test'));
    const { token } = (await res.json()) as { token: string };
    const enviar = (cuerpo: unknown) =>
      app.request('/yo/perfil', {
        method: 'PUT',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
        body: JSON.stringify(cuerpo),
      });
    const primero = await enviar({ nombre: 'Ana María', apellido: 'Demo', intereses: ['robótica', 'nube'], presentacion: 'Hola.' });
    expect(primero.status).toBe(200);
    expect(await primero.json()).toMatchObject({
      nombre: 'Ana María',
      apellido: 'Demo',
      perfil: { carrera: 'Ingeniería en Datos', semestre: 3, intereses: ['robótica', 'nube'], presentacion: 'Hola.' },
    });
    expect((await enviar({ intereses: [], presentacion: '' })).status).toBe(200);
    const [cuenta] = (await itemsConPrefijo('USER#')).filter((c) => c.correo === 'mi.perfil.dynamo@ug.demo.test');
    expect(cuenta).toMatchObject({ nombre: 'Ana María', apellido: 'Demo', intereses: [], presentacion: '', universidad: 'UG', rol: 'ESTUDIANTE' });
  });

  it('R3.8 guardarPerfil sobre un sub sin Registro_Cuenta devuelve null y no crea el ítem', async () => {
    const sub = randomUUID();
    expect(await repo.guardarPerfil(sub, { carrera: 'Arquitectura' })).toBeNull();
    const r = await doc.send(new GetCommand({ TableName: config.tabla, Key: clave.cuenta(sub), ConsistentRead: true }));
    expect(r.Item).toBeUndefined();
    expect(await repo.guardarPerfil(sub, {})).toBeNull();
  });
});
