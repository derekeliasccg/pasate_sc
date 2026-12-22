// Disparadores de Cognito contra DynamoDB Local (Req. 18.8). Requiere `npm run local:db`.
// Usa los adaptadores reales (`reservadorPlazaDynamo`, `registradorCuentaDynamo`) sobre una tabla
// temporal; no se habla con AWS.
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { DeleteCommand, GetCommand, PutCommand, ScanCommand, type DynamoDBDocumentClient } from '@aws-sdk/lib-dynamodb';
import type { RegistroCuenta } from '@pasate/core';
import { crearClienteDocumento, crearClienteDynamo, type ConfigDynamo } from '../src/repositorio/config';
import { clave, contadorRegistrosAItem, cuentaAItem } from '../src/repositorio/items';
import { borrarTabla, crearTablaSiNoExiste } from '../src/repositorio/tabla';
import { procesarPostConfirmacion, registradorCuentaDynamo, type DependenciasPostConfirmacion } from '../src/triggers/postConfirmacion';
import { procesarPreRegistro, reservadorPlazaDynamo, type DependenciasPreRegistro } from '../src/triggers/preRegistro';
import type { EventoPostConfirmacion, EventoPreRegistro } from '../src/triggers/tipos';
import { endpointDynamoPruebas } from './apoyo/dynamoLocal';

const config: ConfigDynamo = {
  region: 'us-east-1',
  endpoint: endpointDynamoPruebas(),
  tabla: `PasateDisparadores-${Date.now()}-${randomUUID().slice(0, 8)}`,
};
const TOPE = 3;

let cliente: DynamoDBClient;
let doc: DynamoDBDocumentClient;
let depsPost: DependenciasPostConfirmacion;

/** Dependencias reales del pre-registro con el tope indicado. */
function depsPre(tope = TOPE): DependenciasPreRegistro {
  return { reservarPlazaRegistro: reservadorPlazaDynamo(doc, config.tabla), tope, log: () => undefined };
}

const BASE = {
  version: '1',
  region: 'us-east-1',
  userPoolId: 'us-east-1_demo',
  userName: 'usuario-demo',
  callerContext: { awsSdkVersion: 'aws-sdk-js-3', clientId: 'cliente-demo' },
};

function eventoPre(triggerSource: string, email: string): EventoPreRegistro {
  return {
    ...BASE,
    triggerSource,
    request: { userAttributes: { email, given_name: 'Ana', family_name: 'Pérez' } },
    response: { autoConfirmUser: false, autoVerifyEmail: false, autoVerifyPhone: false },
  };
}

function eventoPost(sub: string, email: string, triggerSource = 'PostConfirmation_ConfirmSignUp'): EventoPostConfirmacion {
  return {
    ...BASE,
    triggerSource,
    request: { userAttributes: { sub, email, given_name: 'Ana', family_name: 'Pérez' } },
    response: {},
  };
}

async function leerContador(): Promise<number | undefined> {
  const r = await doc.send(new GetCommand({ TableName: config.tabla, Key: clave.contadorRegistros(), ConsistentRead: true }));
  return r.Item?.valor as number | undefined;
}

async function fijarContador(valor: number): Promise<void> {
  await doc.send(new PutCommand({ TableName: config.tabla, Item: contadorRegistrosAItem(valor) }));
}

async function leerCuenta(sub: string) {
  const r = await doc.send(new GetCommand({ TableName: config.tabla, Key: clave.cuenta(sub), ConsistentRead: true }));
  return r.Item;
}

async function contarItems(): Promise<number> {
  const r = await doc.send(new ScanCommand({ TableName: config.tabla, ConsistentRead: true, Select: 'COUNT' }));
  return r.Count ?? 0;
}

/** Desenlace de un pre-registro: `ADMITIDO` o el código del rechazo. */
async function desenlacePre(email: string, deps: DependenciasPreRegistro): Promise<string> {
  try {
    const r = await procesarPreRegistro(eventoPre('PreSignUp_SignUp', email), deps);
    return r.response.autoConfirmUser ? 'ADMITIDO' : 'SIN_CONFIRMAR';
  } catch (e) {
    return (e instanceof Error ? e.message : String(e)).split(':')[0] ?? '';
  }
}

beforeAll(async () => {
  cliente = crearClienteDynamo(config, { maxAttempts: 1 });
  await crearTablaSiNoExiste(cliente, config.tabla);
  doc = crearClienteDocumento(cliente);
  depsPost = { registrarCuenta: registradorCuentaDynamo(doc, config.tabla, async () => undefined), log: () => undefined };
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

describe('Disparador_Preregistro contra DynamoDB Local', () => {
  it('R2.2 rechaza un dominio no permitido con DOMINIO_NO_PERMITIDO sin escribir', async () => {
    const antes = await contarItems();
    await expect(procesarPreRegistro(eventoPre('PreSignUp_SignUp', 'ana@gmail.com'), depsPre())).rejects.toThrow(
      /^DOMINIO_NO_PERMITIDO: /,
    );
    expect(await contarItems()).toBe(antes);
    expect(await leerContador()).toBeUndefined();
  });

  it('R2.4 R2.13 sin contador (0 registros) confirma la Cuenta sin verificar el correo y crea el contador en 1', async () => {
    const r = await procesarPreRegistro(eventoPre('PreSignUp_SignUp', 'ana@espol.demo.test'), depsPre());
    expect(r.response).toEqual({ autoConfirmUser: true, autoVerifyEmail: false, autoVerifyPhone: false });
    expect(await leerContador()).toBe(1);
    const item = await doc.send(new GetCommand({ TableName: config.tabla, Key: clave.contadorRegistros(), ConsistentRead: true }));
    expect(item.Item).toEqual(contadorRegistrosAItem(1));
  });

  it('R2.13 tope en el límite: contador = tope − 1 consume la última plaza y el siguiente se rechaza', async () => {
    await fijarContador(TOPE - 1);
    await expect(procesarPreRegistro(eventoPre('PreSignUp_SignUp', 'ana@ug.demo.test'), depsPre())).resolves.toMatchObject({
      response: { autoConfirmUser: true },
    });
    expect(await leerContador()).toBe(TOPE);
    await expect(procesarPreRegistro(eventoPre('PreSignUp_SignUp', 'luis@ug.demo.test'), depsPre())).rejects.toThrow(
      'TOPE_REGISTROS: El cupo de cuentas de la demo está agotado.',
    );
    expect(await leerContador()).toBe(TOPE);
  });

  it('R2.13 tope 0 rechaza sin crear el contador', async () => {
    await expect(procesarPreRegistro(eventoPre('PreSignUp_SignUp', 'ana@ug.demo.test'), depsPre(0))).rejects.toThrow(
      /^TOPE_REGISTROS: /,
    );
    expect(await leerContador()).toBeUndefined();
  });

  it('R2.13 un contador no numérico falla cerrado con TOPE_REGISTROS', async () => {
    await doc.send(new PutCommand({ TableName: config.tabla, Item: { ...contadorRegistrosAItem(0), valor: 'x' } }));
    expect(await desenlacePre('ana@ug.demo.test', depsPre())).toBe('TOPE_REGISTROS');
  });

  it('R2.13 con 299 de 300, dos altas simultáneas: una admitida, otra TOPE_REGISTROS y contador final 300', async () => {
    await fijarContador(299);
    const deps = depsPre(300);
    const resultados = await Promise.all([desenlacePre('ana@ug.demo.test', deps), desenlacePre('luis@espol.demo.test', deps)]);
    expect([...resultados].sort()).toEqual(['ADMITIDO', 'TOPE_REGISTROS']);
    expect(await leerContador()).toBe(300);

    // La post-confirmación de la cuenta admitida, repetida, no cambia el contador.
    const correo = resultados[0] === 'ADMITIDO' ? 'ana@ug.demo.test' : 'luis@espol.demo.test';
    const sub = randomUUID();
    await procesarPostConfirmacion(eventoPost(sub, correo), depsPost);
    await procesarPostConfirmacion(eventoPost(sub, correo), depsPost);
    expect(await leerContador()).toBe(300);
    expect(await leerCuenta(sub)).toMatchObject({ rol: 'ESTUDIANTE', creadoPorRegistro: true });
  });

  it('R2.13 veinte altas simultáneas con 5 plazas libres: exactamente 5 admitidas', async () => {
    await fijarContador(295);
    const deps = depsPre(300);
    const resultados = await Promise.all(
      Array.from({ length: 20 }, (_, i) => desenlacePre(`persona.${i}@ucsg.demo.test`, deps)),
    );
    expect(resultados.filter((r) => r === 'ADMITIDO')).toHaveLength(5);
    expect(resultados.filter((r) => r === 'TOPE_REGISTROS')).toHaveLength(15);
    expect(await leerContador()).toBe(300);
  });

  it('R2.4 PreSignUp_AdminCreateUser no autoconfirma ni consume plaza aunque el tope esté alcanzado', async () => {
    await fijarContador(TOPE);
    const r = await procesarPreRegistro(eventoPre('PreSignUp_AdminCreateUser', 'org@ucsg.demo.test'), depsPre());
    expect(r.response.autoConfirmUser).toBe(false);
    expect(await leerContador()).toBe(TOPE);
  });
});

describe('Disparador_Postconfirmacion contra DynamoDB Local', () => {
  it('R2.5 R2.11 crea el Registro_Cuenta con Universidad del dominio y Rol ESTUDIANTE sin tocar el contador', async () => {
    await fijarContador(7);
    const sub = randomUUID();
    await procesarPostConfirmacion(eventoPost(sub, 'Ana@UCSG.demo.test'), depsPost);
    expect(await leerCuenta(sub)).toMatchObject({
      ...clave.cuenta(sub),
      entidad: 'CUENTA',
      sub,
      universidad: 'UCSG',
      rol: 'ESTUDIANTE',
      correo: 'ana@ucsg.demo.test',
      intereses: [],
      esDemo: false,
      creadoPorRegistro: true,
    });
    expect(await leerCuenta(sub)).not.toHaveProperty('clubId');
    expect(await leerContador()).toBe(7);
  });

  it('R2.5 no crea el contador si no existe', async () => {
    await procesarPostConfirmacion(eventoPost(randomUUID(), 'luis@ug.demo.test'), depsPost);
    expect(await leerContador()).toBeUndefined();
  });

  it('R2.11 no sobrescribe un organizador existente con el mismo sub', async () => {
    await fijarContador(2);
    const sub = randomUUID();
    const organizador: RegistroCuenta = {
      sub,
      universidad: 'ESPOL',
      rol: 'ORGANIZADOR',
      clubId: 'club-espol',
      correo: 'org@espol.demo.test',
      nombre: 'Organizadora',
      apellido: 'Demo',
      intereses: [],
      esDemo: true,
      creadoPorRegistro: false,
    };
    await doc.send(new PutCommand({ TableName: config.tabla, Item: cuentaAItem(organizador) }));

    await procesarPostConfirmacion(eventoPost(sub, 'otra@ug.demo.test'), depsPost);
    expect(await leerCuenta(sub)).toEqual(cuentaAItem(organizador));
    expect(await leerContador()).toBe(2);
  });

  it('R2.11 PostConfirmation_ConfirmForgotPassword no escribe nada', async () => {
    const antes = await contarItems();
    const sub = randomUUID();
    await procesarPostConfirmacion(eventoPost(sub, 'ana@ug.demo.test', 'PostConfirmation_ConfirmForgotPassword'), depsPost);
    expect(await leerCuenta(sub)).toBeUndefined();
    expect(await contarItems()).toBe(antes);
  });

  it('R2.5 confirmaciones simultáneas de cuentas distintas crean cada Registro_Cuenta', async () => {
    const subs = Array.from({ length: 5 }, () => randomUUID());
    await Promise.all(subs.map((s) => procesarPostConfirmacion(eventoPost(s, 'ana@ug.demo.test'), depsPost)));
    for (const s of subs) expect(await leerCuenta(s)).toMatchObject({ rol: 'ESTUDIANTE', universidad: 'UG' });
    expect(await leerContador()).toBeUndefined();
  });
});
