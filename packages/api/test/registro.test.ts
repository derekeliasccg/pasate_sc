// Registro de estudiantes en la Identidad_Local (`POST /local/auth/registro`) y `PUT /yo/perfil`,
// con el repositorio en memoria. La concurrencia real del Tope_Registros y del correo duplicado se
// prueba contra DynamoDB Local en `registro.integracion.test.ts`.
import { randomUUID } from 'node:crypto';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  CORREOS_CUENTAS_DEMO,
  MENSAJE_CORREO_EXISTENTE,
  MENSAJE_CORREO_RESERVADO,
  MENSAJE_DOMINIO_NO_PERMITIDO,
  MENSAJE_TOPE_REGISTROS,
  type RegistroCuenta,
} from '@pasate/core';
import { createApp } from '../src/app';
import { crearIdentidadLocal, ESTADO_TOPE_REGISTROS } from '../src/identidad/local';
import { crearLoggerJson } from '../src/log';
import { RepositorioMemoria } from '../src/repositorio/memoria';

const ENV_LOCAL = { PASATE_ENTORNO: 'local', PASATE_IDENTIDAD: 'local' };
const ORIGEN = 'http://localhost:5173';
const AHORA = new Date('2026-12-21T15:00:00.000Z');

let repo: RepositorioMemoria;
let lineasLog: string[];
let app: ReturnType<typeof createApp>;

function crearApp(tope?: number) {
  const identidad = crearIdentidadLocal({
    credenciales: repo,
    reloj: () => AHORA,
    env: ENV_LOCAL,
    ...(tope !== undefined ? { topeRegistros: tope } : {}),
  });
  return createApp({
    repo,
    identidad: identidad.resolver,
    rutasIdentidadLocal: identidad.rutas,
    reloj: () => AHORA,
    log: crearLoggerJson((l) => lineasLog.push(l)),
    origenWeb: ORIGEN,
  });
}

const formulario = (cambios: Record<string, unknown> = {}) => ({
  correo: 'Nueva.Persona@UG.demo.test',
  contrasena: 'claveprueba1',
  nombre: 'Ana',
  apellido: 'Ficticia',
  carrera: 'Ingeniería en Datos',
  semestre: 3,
  ...cambios,
});

const post = (cuerpo: unknown, cabeceras: Record<string, string> = {}): RequestInit => ({
  method: 'POST',
  headers: { 'content-type': 'application/json', ...cabeceras },
  body: JSON.stringify(cuerpo),
});

const registrar = (cuerpo: unknown, a = app) => a.request('/local/auth/registro', post(cuerpo));

async function cuerpoDe(res: Response) {
  return (await res.json()) as Record<string, unknown> & { campos?: { campo: string; mensaje: string }[] };
}

/** Estado persistido que el registro podría cambiar. */
const instantanea = () => structuredClone({ cuentas: [...repo.cuentas], credenciales: [...repo.credenciales], contador: repo.contadorRegistros });

beforeEach(() => {
  repo = new RepositorioMemoria();
  lineasLog = [];
  app = crearApp();
});

describe('POST /local/auth/registro', () => {
  it('R2.1 R2.5 R2.12 crea la Cuenta, responde 201 con un token válido y /yo devuelve ESTUDIANTE de UG con carrera y semestre', async () => {
    const res = await registrar(formulario());
    expect(res.status).toBe(201);
    const { token, expiraEn } = (await res.json()) as { token: string; expiraEn: string };
    expect(token.split('.')).toHaveLength(3);
    expect(new Date(expiraEn).getTime()).toBe(AHORA.getTime() + 60 * 60 * 1000);

    const yo = await app.request('/yo', { headers: { authorization: `Bearer ${token}` } });
    expect(yo.status).toBe(200);
    expect(await yo.json()).toMatchObject({
      correo: 'nueva.persona@ug.demo.test',
      nombre: 'Ana',
      apellido: 'Ficticia',
      universidad: 'UG',
      rol: 'ESTUDIANTE',
      perfil: { carrera: 'Ingeniería en Datos', semestre: 3, intereses: [] },
      esDemo: false,
    });
    expect(repo.contadorRegistros).toBe(1);
    const [cuenta] = [...repo.cuentas.values()];
    expect(cuenta).toMatchObject({ creadoPorRegistro: true, esDemo: false });
    expect(cuenta).not.toHaveProperty('clubId');
  });

  it('R2.9 guarda solo el hash scrypt: la contraseña no queda en el repositorio ni en los logs, y sirve para iniciar sesión', async () => {
    expect((await registrar(formulario())).status).toBe(201);
    const guardado = JSON.stringify([...repo.credenciales, ...repo.cuentas]);
    expect(guardado).not.toContain('claveprueba1');
    const login = await app.request('/local/auth/login', post({ correo: 'nueva.persona@ug.demo.test', contrasena: 'claveprueba1' }));
    expect(login.status).toBe(200);
    const logs = lineasLog.join('\n');
    for (const dato of ['claveprueba1', 'nueva.persona', 'Ficticia']) expect(logs).not.toContain(dato);
  });

  it('R2.2 R2.3 un dominio no permitido responde 400 DOMINIO_NO_PERMITIDO en el campo correo con la lista de dominios, sin escribir', async () => {
    const antes = instantanea();
    for (const correo of ['ana@gmail.com', 'ana@espol.edu.ec', 'ana@sub.ug.demo.test', 'sin-arroba']) {
      const res = await registrar(formulario({ correo }));
      expect(res.status, correo).toBe(400);
      const cuerpo = await cuerpoDe(res);
      expect(cuerpo.codigo).toBe('DOMINIO_NO_PERMITIDO');
      expect(cuerpo.campos).toEqual([{ campo: 'correo', mensaje: MENSAJE_DOMINIO_NO_PERMITIDO }]);
      expect(MENSAJE_DOMINIO_NO_PERMITIDO).toContain('@espol.demo.test, @ug.demo.test o @ucsg.demo.test');
    }
    expect(instantanea()).toEqual(antes);
  });

  it('R2.11 el correo de una Cuenta_Demo responde 400 CORREO_RESERVADO sin consumir plaza', async () => {
    repo.contadorRegistros = 4;
    const res = await registrar(formulario({ correo: CORREOS_CUENTAS_DEMO.orgEspol.toUpperCase() }));
    expect(res.status).toBe(400);
    expect(await cuerpoDe(res)).toMatchObject({ codigo: 'CORREO_RESERVADO', campos: [{ campo: 'correo', mensaje: MENSAJE_CORREO_RESERVADO }] });
    expect(repo.contadorRegistros).toBe(4);
    expect(repo.cuentas.size).toBe(0);
  });

  it('R2.6 un correo ya registrado responde 409 CORREO_EXISTENTE sin modificar la Cuenta ni consumir plaza', async () => {
    expect((await registrar(formulario())).status).toBe(201);
    const antes = instantanea();
    const res = await registrar(formulario({ correo: ' NUEVA.persona@ug.demo.test ', contrasena: 'otraclave99', nombre: 'Intrusa', semestre: 9 }));
    expect(res.status).toBe(409);
    expect(await cuerpoDe(res)).toMatchObject({ codigo: 'CORREO_EXISTENTE', campos: [{ campo: 'correo', mensaje: MENSAJE_CORREO_EXISTENTE }] });
    expect(instantanea()).toEqual(antes);
    // La contraseña original sigue siendo la válida.
    expect((await app.request('/local/auth/login', post({ correo: 'nueva.persona@ug.demo.test', contrasena: 'otraclave99' }))).status).toBe(401);
  });

  it('R2.6 un correo del seed (credencial existente) tampoco se sobrescribe', async () => {
    const sub = randomUUID();
    const organizador: RegistroCuenta = {
      sub,
      correo: 'org.existente@espol.demo.test',
      nombre: 'Org',
      apellido: 'Existente',
      universidad: 'ESPOL',
      rol: 'ORGANIZADOR',
      clubId: 'club-x',
      intereses: [],
      esDemo: true,
      creadoPorRegistro: false,
    };
    repo.cuentas.set(sub, organizador);
    repo.credenciales.set(organizador.correo, { sub, hash: 'aGFzaA==', sal: 'c2Fs' });
    const antes = instantanea();
    const res = await registrar(formulario({ correo: organizador.correo }));
    expect(res.status).toBe(409);
    expect(instantanea()).toEqual(antes);
  });

  it(`R2.13 tope en el límite: con tope − 1 registros se admite uno y el siguiente recibe ${ESTADO_TOPE_REGISTROS} TOPE_REGISTROS`, async () => {
    app = crearApp(3);
    repo.contadorRegistros = 2;
    expect((await registrar(formulario({ correo: 'a@ucsg.demo.test' }))).status).toBe(201);
    expect(repo.contadorRegistros).toBe(3);

    const antes = instantanea();
    const res = await registrar(formulario({ correo: 'b@ucsg.demo.test' }));
    expect(res.status).toBe(ESTADO_TOPE_REGISTROS);
    const cuerpo = await cuerpoDe(res);
    expect(cuerpo).toMatchObject({ codigo: 'TOPE_REGISTROS', mensaje: MENSAJE_TOPE_REGISTROS });
    expect(cuerpo).not.toHaveProperty('campos');
    expect(instantanea()).toEqual(antes);
  });

  it('R2.13 sin PASATE_TOPE_REGISTROS el tope es 300, como en el disparador', async () => {
    repo.contadorRegistros = 299;
    expect((await registrar(formulario({ correo: 'a@ug.demo.test' }))).status).toBe(201);
    expect((await registrar(formulario({ correo: 'b@ug.demo.test' }))).status).toBe(ESTADO_TOPE_REGISTROS);
    expect(repo.contadorRegistros).toBe(300);
  });

  it('R2.8 datos inválidos responden 400 VALIDACION con un error por campo, sin escribir', async () => {
    const res = await registrar(formulario({ contrasena: 'corta', nombre: '', carrera: 'X', semestre: 13 }));
    expect(res.status).toBe(400);
    const cuerpo = await cuerpoDe(res);
    expect(cuerpo.codigo).toBe('VALIDACION');
    expect(cuerpo.campos?.map((c) => c.campo)).toEqual(['contrasena', 'nombre', 'carrera', 'semestre']);
    expect(repo.cuentas.size + repo.credenciales.size).toBe(0);
    expect(repo.contadorRegistros).toBeUndefined();
  });

  it('R1.6 R18.6 universidad, rol, club y sub enviados en el cuerpo, la consulta o las cabeceras se ignoran', async () => {
    const res = await app.request(
      '/local/auth/registro?universidad=ESPOL&rol=ORGANIZADOR',
      post(formulario({ universidad: 'ESPOL', rol: 'ORGANIZADOR', clubId: 'club-ajeno', sub: 'sub-elegido', esDemo: true }), {
        'x-universidad': 'UCSG',
        'x-rol': 'ORGANIZADOR',
      }),
    );
    expect(res.status).toBe(201);
    const [cuenta] = [...repo.cuentas.values()];
    expect(cuenta).toMatchObject({ universidad: 'UG', rol: 'ESTUDIANTE', esDemo: false, creadoPorRegistro: true });
    expect(cuenta).not.toHaveProperty('clubId');
    expect(cuenta?.sub).not.toBe('sub-elegido');
  });

  it('R1.13 un registro desde otro origen recibe 403 ORIGEN_NO_PERMITIDO sin escribir', async () => {
    const res = await app.request('/local/auth/registro', post(formulario(), { origin: 'https://ajeno.example' }));
    expect(res.status).toBe(403);
    expect(await cuerpoDe(res)).toMatchObject({ codigo: 'ORIGEN_NO_PERMITIDO' });
    expect(repo.cuentas.size).toBe(0);
  });
});

describe('PUT /yo/perfil', () => {
  async function tokenRegistrado(correo = 'perfil@ucsg.demo.test'): Promise<string> {
    const res = await registrar(formulario({ correo }));
    expect(res.status).toBe(201);
    return ((await res.json()) as { token: string }).token;
  }
  const put = async (token: string, cuerpo: unknown): Promise<Response> =>
    app.request('/yo/perfil', {
      method: 'PUT',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
      body: JSON.stringify(cuerpo),
    });

  it('R3.5 el estudiante guarda carrera y semestre en su propio Registro_Cuenta', async () => {
    const token = await tokenRegistrado();
    const res = await put(token, { carrera: 'Arquitectura', semestre: 8 });
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ universidad: 'UCSG', rol: 'ESTUDIANTE', perfil: { carrera: 'Arquitectura', semestre: 8 } });
    const yo = await app.request('/yo', { headers: { authorization: `Bearer ${token}` } });
    expect(await yo.json()).toMatchObject({ perfil: { carrera: 'Arquitectura', semestre: 8 } });
  });

  it('R3.6 R3.8 correo, universidad, rol, club y sub del cuerpo se ignoran: solo cambia la Cuenta de la Sesion', async () => {
    await tokenRegistrado('otro@ug.demo.test');
    const token = await tokenRegistrado();
    const otroAntes = structuredClone([...repo.cuentas.values()].find((c) => c.correo === 'otro@ug.demo.test'));
    const res = await put(token, {
      semestre: 4,
      correo: 'otro@ug.demo.test',
      universidad: 'ESPOL',
      rol: 'ORGANIZADOR',
      clubId: 'club-x',
      sub: otroAntes?.sub,
    });
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ correo: 'perfil@ucsg.demo.test', universidad: 'UCSG', rol: 'ESTUDIANTE', perfil: { semestre: 4 } });
    expect([...repo.cuentas.values()].find((c) => c.correo === 'otro@ug.demo.test')).toEqual(otroAntes);
  });

  it('R2.8 R3.7 carrera o semestre inválidos responden 400 VALIDACION sin modificar el registro', async () => {
    const token = await tokenRegistrado();
    const antes = structuredClone([...repo.cuentas.values()]);
    const res = await put(token, { carrera: 'X', semestre: 0 });
    expect(res.status).toBe(400);
    expect((await cuerpoDe(res)).campos?.map((c) => c.campo)).toEqual(['carrera', 'semestre']);
    expect([...repo.cuentas.values()]).toEqual(antes);
  });

  it('R3.6 a un organizador se le descartan carrera, rol y club: responde 200 sin cambios', async () => {
    const sub = randomUUID();
    repo.cuentas.set(sub, {
      sub,
      correo: 'org@ug.demo.test',
      nombre: 'Org',
      apellido: 'Prueba',
      universidad: 'UG',
      rol: 'ORGANIZADOR',
      clubId: 'club-ug',
      intereses: [],
      esDemo: true,
      creadoPorRegistro: false,
    });
    const antes = structuredClone(repo.cuentas.get(sub));
    const identidad = async () => sub;
    const appOrg = createApp({ repo, identidad, reloj: () => AHORA, log: () => {}, origenWeb: ORIGEN });
    const res = await appOrg.request('/yo/perfil', {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ carrera: 'Arquitectura', rol: 'ESTUDIANTE', clubId: 'otro' }),
    });
    expect(res.status).toBe(200);
    expect(repo.cuentas.get(sub)).toEqual(antes);
  });
});
