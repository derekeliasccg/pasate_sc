// Integración del seed y el reset contra DynamoDB Local, en una tabla de nombre único.
// Requiere `npm run local:db`; si DynamoDB Local no responde, el `globalSetup` del proyecto
// `scripts-integracion` aborta la ejecución con esa pista.
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { GetCommand, PutCommand, ScanCommand, UpdateCommand, type DynamoDBDocumentClient } from '@aws-sdk/lib-dynamodb';
import { crearClienteDocumento } from '@pasate/api/config';
import { RepositorioDynamo } from '@pasate/api/dynamo';
import { verificarContrasena } from '@pasate/api/hashLocal';
import { clave, contadorRegistrosAItem, credLocalAItem, cuentaAItem } from '@pasate/api/items';
import { borrarTabla, crearTablaSiNoExiste } from '@pasate/api/tabla';
import type { Evento } from '@pasate/core';
import { crearDatosDemo, ID_CLUB, ID_CUENTA, ID_EVENTO } from '../datos-demo';
import { crearClienteLocal, endpointLocal } from '../lib/local';
import { restablecer, sembrar } from '../lib/seed-local';

const endpoint = endpointLocal();
const tabla = `PasateSeedPrueba-${Date.now()}-${randomUUID().slice(0, 8)}`;
const AHORA = new Date('2026-12-15T17:30:00.000Z');
// Contraseña generada al vuelo: no es un secreto y no se guarda en ningún archivo.
const CONTRASENA = `prueba-${randomUUID()}-1a`;
const datos = crearDatosDemo(AHORA);

let cliente: DynamoDBClient;
let doc: DynamoDBDocumentClient;

type ItemTabla = Record<string, unknown> & { PK: string; SK: string };

/** Contenido de la tabla ordenado; de las credenciales locales quita hash y sal (llevan sal aleatoria). */
async function estado(): Promise<ItemTabla[]> {
  const items: ItemTabla[] = [];
  let inicio: Record<string, unknown> | undefined;
  do {
    const r = await doc.send(new ScanCommand({ TableName: tabla, ConsistentRead: true, ExclusiveStartKey: inicio }));
    items.push(...((r.Items ?? []) as ItemTabla[]));
    inicio = r.LastEvaluatedKey;
  } while (inicio);
  return items
    .map((i) => {
      if (i.entidad !== 'CRED_LOCAL') return i;
      const { hash: _hash, sal: _sal, ...resto } = i;
      return resto as ItemTabla;
    })
    .sort((a, b) => `${a.PK}|${a.SK}`.localeCompare(`${b.PK}|${b.SK}`));
}

async function credencial(correo: string) {
  const r = await doc.send(new GetCommand({ TableName: tabla, Key: clave.credLocal(correo), ConsistentRead: true }));
  return r.Item as { sub: string; hash: string; sal: string } | undefined;
}

beforeAll(async () => {
  cliente = crearClienteLocal(endpoint);
  await crearTablaSiNoExiste(cliente, tabla);
  doc = crearClienteDocumento(cliente);
});

afterAll(async () => {
  if (cliente) {
    await borrarTabla(cliente, tabla).catch(() => undefined);
    cliente.destroy();
  }
});

describe('seed y reset locales contra DynamoDB Local', () => {
  let inicial: ItemTabla[];

  it('R4.1 el seed escribe clubes, cuentas, credenciales, eventos, reservas y el contador de registros', async () => {
    const r = await sembrar(doc, tabla, { ahora: AHORA, contrasena: CONTRASENA });
    expect(r).toMatchObject({
      clubes: datos.clubes.length,
      cuentas: datos.cuentas.length,
      eventos: datos.eventos.length,
      reservas: datos.reservas.length,
    });
    inicial = await estado();
    expect(inicial).toHaveLength(r.items);
    const cuenta = (entidad: string) => inicial.filter((i) => i.entidad === entidad).length;
    expect(cuenta('CLUB')).toBe(datos.clubes.length);
    expect(cuenta('CUENTA')).toBe(datos.cuentas.length);
    expect(cuenta('CRED_LOCAL')).toBe(datos.cuentas.length);
    expect(cuenta('EVENTO')).toBe(datos.eventos.length);
    expect(cuenta('RESERVA')).toBe(datos.reservas.length);
    expect(inicial.find((i) => i.PK === 'COUNTER#REGISTROS')).toMatchObject({ valor: 0 });
    expect(JSON.stringify(inicial)).not.toContain(CONTRASENA);
  });

  it('R4.4 la contraseña demo verifica contra la credencial local, que solo guarda hash y sal', async () => {
    const org = datos.cuentas.find((c) => c.sub === ID_CUENTA.orgEspol);
    const cred = await credencial(org?.correo ?? '');
    expect(cred?.sub).toBe(ID_CUENTA.orgEspol);
    expect(cred).not.toHaveProperty('contrasena');
    expect(await verificarContrasena(CONTRASENA, { hash: cred?.hash ?? '', sal: cred?.sal ?? '' })).toBe(true);
    expect(await verificarContrasena(`${CONTRASENA}x`, { hash: cred?.hash ?? '', sal: cred?.sal ?? '' })).toBe(false);
  });

  it('R4.11 volver a ejecutar el seed sobre sus propios datos es idempotente', async () => {
    await sembrar(doc, tabla, { ahora: AHORA, contrasena: CONTRASENA });
    expect(await estado()).toEqual(inicial);
  });

  it.each(['demo local 2026', ' demo-local-2026', 'demo-local-2026 '])(
    'R4.4 una contraseña con espacios (%j) se rechaza antes de sembrar o vaciar la tabla',
    async (mala) => {
      await expect(sembrar(doc, tabla, { ahora: AHORA, contrasena: mala })).rejects.toThrow(/espacios/);
      await expect(restablecer(doc, tabla, { ahora: AHORA, contrasena: mala })).rejects.toThrow(/espacios/);
      expect(await estado()).toEqual(inicial);
    },
  );

  it('R4.4 una contraseña de 257 caracteres se rechaza antes de sembrar o vaciar la tabla', async () => {
    const larga = `a1${'x'.repeat(255)}`;
    expect(larga).toHaveLength(257);
    await expect(sembrar(doc, tabla, { ahora: AHORA, contrasena: larga })).rejects.toThrow(/256 caracteres/);
    await expect(restablecer(doc, tabla, { ahora: AHORA, contrasena: larga })).rejects.toThrow(/256 caracteres/);
    expect(await estado()).toEqual(inicial);
  });

  it('R4.11 el reset elimina lo creado después del seed y deja exactamente el estado inicial', async () => {
    const repo = new RepositorioDynamo(doc, tabla);
    const sub = `registrado-${randomUUID()}`;
    const correo = 'nueva.persona@ug.demo.test';

    // Cuenta registrada con su credencial local y el contador de registros.
    await doc.send(
      new PutCommand({
        TableName: tabla,
        Item: cuentaAItem({
          sub,
          universidad: 'UG',
          rol: 'ESTUDIANTE',
          correo,
          nombre: 'Nueva',
          apellido: 'Persona',
          intereses: [],
          esDemo: false,
          creadoPorRegistro: true,
        }),
      }),
    );
    await doc.send(new PutCommand({ TableName: tabla, Item: credLocalAItem(correo, sub, 'aGFzaA==', 'c2Fs', false) }));
    await doc.send(new PutCommand({ TableName: tabla, Item: contadorRegistrosAItem(5) }));

    // Evento nuevo y reserva nueva (sobre un evento demo, que sube su contador).
    const demo = datos.eventos.find((e) => e.id === ID_EVENTO.ugPublicoGeneral) as Evento;
    const nuevo: Evento = { ...demo, id: `nuevo-${randomUUID()}`, esDemo: false };
    await repo.crearEvento(nuevo);
    expect(await repo.reservar(demo, { sub, universidad: 'UG', rol: 'ESTUDIANTE' }, 'INTERNA', AHORA)).toMatchObject({ ok: true });

    // Asistencia sobre una reserva demo y cambios en un perfil y un club demo.
    await doc.send(
      new UpdateCommand({
        TableName: tabla,
        Key: clave.reserva(ID_EVENTO.espolInvitadasUg, ID_CUENTA.estUg2),
        UpdateExpression: 'SET asistenciaEn = :a',
        ExpressionAttributeValues: { ':a': AHORA.toISOString() },
      }),
    );
    await doc.send(
      new UpdateCommand({
        TableName: tabla,
        Key: clave.cuenta(ID_CUENTA.estUcsg1),
        UpdateExpression: 'SET presentacion = :p',
        ExpressionAttributeValues: { ':p': 'Cambio posterior al seed' },
      }),
    );
    await doc.send(
      new UpdateCommand({
        TableName: tabla,
        Key: clave.club(ID_CLUB.UG),
        UpdateExpression: 'SET descripcion = :d',
        ExpressionAttributeValues: { ':d': 'Descripción editada después del seed.' },
      }),
    );

    const modificado = await estado();
    expect(modificado).not.toEqual(inicial);

    // El seed no pisa datos ajenos: se detiene, sin escribir, y pide el reset.
    await expect(sembrar(doc, tabla, { ahora: AHORA, contrasena: CONTRASENA })).rejects.toThrow(/reset:local/);
    expect(await estado()).toEqual(modificado);

    const r = await restablecer(doc, tabla, { ahora: AHORA, contrasena: CONTRASENA });
    expect(r.borrados).toBe(modificado.length);
    expect(await estado()).toEqual(inicial);
    expect(await credencial(correo)).toBeUndefined();

    const est = datos.cuentas.find((c) => c.sub === ID_CUENTA.estUg1);
    const cred = await credencial(est?.correo ?? '');
    expect(await verificarContrasena(CONTRASENA, { hash: cred?.hash ?? '', sal: cred?.sal ?? '' })).toBe(true);
  });
});
