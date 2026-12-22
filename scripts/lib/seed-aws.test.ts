// Seed de AWS sin red: `mapearSubs` y las llamadas a un Cognito simulado.
// La escritura en DynamoDB y el reset se prueban contra DynamoDB Local en
// `test/seed-aws.integracion.test.ts`.
import { describe, expect, it } from 'vitest';
import {
  AdminCreateUserCommand,
  AdminGetUserCommand,
  AdminSetUserPasswordCommand,
} from '@aws-sdk/client-cognito-identity-provider';
import { crearDatosDemo, ID_CUENTA, ID_EVENTO } from '../datos-demo';
import { CognitoFalso } from '../test/apoyo/cognitoFalso';
import { asegurarUsuariosDemo, listarUsuariosNoDemo, mapearSubs } from './seed-aws';
import { itemsDelSeed } from './seed-local';

const AHORA = new Date('2026-12-15T17:30:00.000Z');
const CONTRASENA = 'prueba-seed-aws-2026';
const POOL = 'us-east-1_SeedPrueba';
const datos = crearDatosDemo(AHORA);
const mapaDe = () => new Map(datos.cuentas.map((c, i) => [c.sub, `cognito-sub-${i}`]));

describe('mapearSubs', () => {
  it('R4.4 sustituye los sub del dataset por los de Cognito en cuentas y reservas y descarta LOCALAUTH#', async () => {
    const items = await itemsDelSeed(datos, CONTRASENA);
    const copia = structuredClone(items);
    const mapa = mapaDe();
    const r = mapearSubs(items, mapa);

    expect(items).toEqual(copia);
    expect(r.some((i) => i.PK.startsWith('LOCALAUTH#'))).toBe(false);
    expect(r).toHaveLength(items.length - datos.cuentas.length);

    const texto = JSON.stringify(r);
    for (const c of datos.cuentas) expect(texto).not.toContain(`"${c.sub}"`);
    for (const c of datos.cuentas) expect(texto).not.toContain(`#${c.sub}"`);

    const cuenta = r.find((i) => i.entidad === 'CUENTA' && i.correo === 'lucia.mendoza@ug.demo.test');
    expect(cuenta).toMatchObject({ PK: `USER#${mapa.get(ID_CUENTA.estUg1)}`, SK: 'PERFIL', sub: mapa.get(ID_CUENTA.estUg1), rol: 'ESTUDIANTE' });

    const sub = mapa.get(ID_CUENTA.estUg2);
    const reserva = r.find((i) => i.entidad === 'RESERVA' && i.eventoId === ID_EVENTO.espolInvitadasUg);
    expect(reserva).toMatchObject({ PK: `EVENT#${ID_EVENTO.espolInvitadasUg}`, SK: `RES#${sub}`, GSI2PK: `USER#${sub}`, sub });

    // Clubes, eventos y contador no cambian.
    const sinPersonas = (lista: typeof items) => lista.filter((i) => !['CUENTA', 'RESERVA', 'CRED_LOCAL'].includes(i.entidad));
    expect(sinPersonas(r)).toEqual(sinPersonas(items));
  });

  it('R4.4 lanza si falta un sub o si el mapa no es inyectivo', async () => {
    const items = await itemsDelSeed(datos, CONTRASENA);
    const incompleto = mapaDe();
    incompleto.delete(ID_CUENTA.estUcsg2);
    expect(() => mapearSubs(items, incompleto)).toThrow(/Falta el sub/);
    const repetido = mapaDe();
    repetido.set(ID_CUENTA.orgUg, 'cognito-sub-0');
    expect(() => mapearSubs(items, repetido)).toThrow(/mismo sub/);
  });
});

describe('Cuentas_Demo en Cognito', () => {
  it('R4.4 AdminCreateUser con SUPPRESS y contraseña permanente; no imprime la contraseña', async () => {
    const cognito = new CognitoFalso(POOL, 'cliente');
    const lineas: string[] = [];
    const mapa = await asegurarUsuariosDemo(cognito, POOL, datos.cuentas, CONTRASENA, (l) => lineas.push(l));

    expect(mapa.size).toBe(datos.cuentas.length);
    const creaciones = cognito.llamadas.filter((l) => l.comando === AdminCreateUserCommand.name);
    expect(creaciones).toHaveLength(datos.cuentas.length);
    for (const { input } of creaciones) {
      expect(input).toMatchObject({ UserPoolId: POOL, MessageAction: 'SUPPRESS' });
      const nombres = (input.UserAttributes as Array<{ Name: string; Value: string }>).map((a) => `${a.Name}=${a.Name === 'email_verified' ? a.Value : '*'}`);
      expect(nombres.sort()).toEqual(['email=*', 'email_verified=true', 'family_name=*', 'given_name=*']);
      expect(input).not.toHaveProperty('TemporaryPassword');
    }
    const contrasenas = cognito.llamadas.filter((l) => l.comando === AdminSetUserPasswordCommand.name);
    expect(contrasenas).toHaveLength(datos.cuentas.length);
    for (const { input } of contrasenas) expect(input).toMatchObject({ Password: CONTRASENA, Permanent: true });
    expect(cognito.llamadas.filter((l) => l.comando === AdminGetUserCommand.name)).toHaveLength(datos.cuentas.length);

    for (const c of datos.cuentas) {
      const u = [...cognito.usuarios.values()].find((x) => x.correo === c.correo);
      expect(mapa.get(c.sub)).toBe(u?.sub);
      expect(u).toMatchObject({ contrasena: CONTRASENA, permanente: true });
    }
    expect(lineas.join('\n')).not.toContain(CONTRASENA);
  });

  it('R4.4 si la cuenta ya existe continúa, conserva su sub y vuelve a fijar la contraseña', async () => {
    const cognito = new CognitoFalso(POOL, 'cliente');
    const primero = await asegurarUsuariosDemo(cognito, POOL, datos.cuentas, CONTRASENA);
    const segundo = await asegurarUsuariosDemo(cognito, POOL, datos.cuentas, `${CONTRASENA}-otra1`);
    expect(segundo).toEqual(primero);
    expect(cognito.usuarios.size).toBe(datos.cuentas.length);
    expect([...cognito.usuarios.values()].every((u) => u.contrasena === `${CONTRASENA}-otra1`)).toBe(true);
  });

  it('R4.11 lista solo los usuarios que no son Cuentas_Demo, con paginación', async () => {
    const cognito = new CognitoFalso(POOL, 'cliente');
    await asegurarUsuariosDemo(cognito, POOL, datos.cuentas, CONTRASENA);
    const registrados = Array.from({ length: 70 }, (_, i) => cognito.registrar(`registrado.${i}@ug.demo.test`).sub);
    const demo = new Set(datos.cuentas.map((c) => c.correo));
    expect((await listarUsuariosNoDemo(cognito, POOL, demo)).sort()).toEqual(registrados.sort());
    expect(cognito.llamadas.filter((l) => l.comando === 'ListUsersCommand').length).toBeGreaterThan(1);
  });
});
