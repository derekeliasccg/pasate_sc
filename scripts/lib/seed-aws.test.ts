// Seed de AWS sin red: `mapearSubs`, la procedencia de las Cuentas_Demo y las llamadas a un
// Cognito simulado. La escritura en DynamoDB y el reset se prueban contra DynamoDB Local en
// `test/seed-aws.integracion.test.ts`.
import { describe, expect, it } from 'vitest';
import {
  AdminCreateUserCommand,
  AdminGetUserCommand,
  AdminSetUserPasswordCommand,
} from '@aws-sdk/client-cognito-identity-provider';
import { cuentaAItem } from '@pasate/api/items';
import { crearDatosDemo, ID_CUENTA, ID_EVENTO } from '../datos-demo';
import { CognitoFalso } from '../test/apoyo/cognitoFalso';
import {
  clavesConocidasDelSeed,
  ColisionCuentaDemo,
  crearUsuariosDemo,
  fijarContrasenasDemo,
  listarUsuariosNoDemo,
  mapearSubs,
  motivoIncoherencia,
  subDeCorreo,
} from './seed-aws';
import { itemsDelSeed } from './seed-local';

const AHORA = new Date('2026-12-15T17:30:00.000Z');
const CONTRASENA = 'prueba-seed-aws-2026';
const POOL = 'us-east-1_SeedPrueba';
const datos = crearDatosDemo(AHORA);
const mapaDe = () => new Map(datos.cuentas.map((c, i) => [c.sub, `cognito-sub-${i}`]));
const organizadora = datos.cuentas.find((c) => c.sub === ID_CUENTA.orgEspol)!;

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

describe('clavesConocidasDelSeed', () => {
  it('R4.11 con todas las cuentas verificadas coincide con las claves del seed; sin ellas omite cuentas y reservas', async () => {
    const mapa = mapaDe();
    const todas = new Set(mapearSubs(await itemsDelSeed(datos, CONTRASENA), mapa).map((i) => `${i.PK}\u0000${i.SK}`));
    expect(clavesConocidasDelSeed(datos, mapa)).toEqual(todas);

    const ninguna = clavesConocidasDelSeed(datos, new Map());
    expect(ninguna.size).toBe(todas.size - datos.cuentas.length - datos.reservas.length);
    for (const k of ninguna) expect(k).not.toMatch(/^USER#|RES#/);
  });
});

describe('motivoIncoherencia', () => {
  const sub = 'sub-real';
  const coherente = cuentaAItem({ ...organizadora, sub });

  it('R4.4 acepta solo un Registro_Cuenta demo del seed con el mismo correo, Rol, Universidad y Club', () => {
    expect(motivoIncoherencia(coherente, sub, organizadora)).toBeNull();
    expect(motivoIncoherencia({ ...coherente, correo: organizadora.correo.toUpperCase() }, sub, organizadora)).toBeNull();
  });

  it.each([
    ['sin registro', undefined, /no hay Registro_Cuenta/],
    ['creado por registro', { ...coherente, creadoPorRegistro: true }, /auto-registro/],
    ['sin marca demo', { ...coherente, esDemo: false }, /demo/],
    ['otro rol', { ...coherente, rol: 'ESTUDIANTE' }, /Rol/],
    ['otro club', { ...coherente, clubId: 'otro-club' }, /Club/],
    ['sin club', { ...coherente, clubId: undefined }, /Club/],
    ['otra universidad', { ...coherente, universidad: 'UG' }, /Universidad/],
    ['otro correo', { ...coherente, correo: 'otra@espol.demo.test' }, /correo/],
    ['otro sub', { ...coherente, sub: 'otro' }, /sub/],
  ])('R4.4 rechaza un Registro_Cuenta %s', (_caso, item, motivo) => {
    expect(motivoIncoherencia(item, sub, organizadora)).toMatch(motivo);
  });
});

describe('Cuentas_Demo en Cognito', () => {
  it('R4.4 AdminCreateUser con SUPPRESS y contraseña permanente', async () => {
    const cognito = new CognitoFalso(POOL, 'cliente');
    const mapa = await crearUsuariosDemo(cognito, POOL, datos.cuentas);
    await fijarContrasenasDemo(cognito, POOL, datos.cuentas, CONTRASENA);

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
  });

  it('R4.4 si el correo apareció en Cognito, crearUsuariosDemo se detiene sin adoptar ese usuario', async () => {
    const cognito = new CognitoFalso(POOL, 'cliente');
    const intruso = cognito.registrar(organizadora.correo, 'clave-ajena-2026');
    await expect(crearUsuariosDemo(cognito, POOL, [organizadora])).rejects.toBeInstanceOf(ColisionCuentaDemo);
    expect(cognito.usuarios.size).toBe(1);
    expect(cognito.usuarios.get(intruso.sub)?.contrasena).toBe('clave-ajena-2026');
  });

  it('R4.4 subDeCorreo devuelve undefined si el correo no existe y el sub si existe, solo con lecturas', async () => {
    const cognito = new CognitoFalso(POOL, 'cliente');
    expect(await subDeCorreo(cognito, POOL, organizadora.correo)).toBeUndefined();
    const u = cognito.registrar(organizadora.correo);
    expect(await subDeCorreo(cognito, POOL, organizadora.correo.toUpperCase())).toBe(u.sub);
    expect(new Set(cognito.llamadas.map((l) => l.comando))).toEqual(new Set([AdminGetUserCommand.name]));
  });

  it('R4.11 lista solo los usuarios que no son Cuentas_Demo, con paginación', async () => {
    const cognito = new CognitoFalso(POOL, 'cliente');
    await crearUsuariosDemo(cognito, POOL, datos.cuentas);
    const registrados = Array.from({ length: 70 }, (_, i) => cognito.registrar(`registrado.${i}@ug.demo.test`).sub);
    const demo = new Set(datos.cuentas.map((c) => c.correo));
    expect((await listarUsuariosNoDemo(cognito, POOL, demo)).sort()).toEqual(registrados.sort());
    expect(cognito.llamadas.filter((l) => l.comando === 'ListUsersCommand').length).toBeGreaterThan(1);
  });
});
