// Pruebas HTTP de la app Hono con la Identidad_Local y un repositorio en memoria.
// Las contraseñas se generan en cada ejecución; no se usa el `.env`.
import { randomBytes, randomUUID } from 'node:crypto';
import { beforeEach, describe, expect, it } from 'vitest';
import { LONGITUD_MAX_CONTRASENA, type Club, type Evento, type RegistroCuenta } from '@pasate/core';
import { CABECERA_ID_SOLICITUD, createApp } from '../src/app';
import { hashearContrasena } from '../src/identidad/hashLocal';
import { crearIdentidadLocal, DURACION_TOKEN_SEGUNDOS } from '../src/identidad/local';
import { crearLoggerJson } from '../src/log';
import { claveReservaMemoria, RepositorioMemoria } from '../src/repositorio/memoria';

const ENV_LOCAL = { PASATE_ENTORNO: 'local', PASATE_IDENTIDAD: 'local' };
const ORIGEN = 'http://localhost:5173';
const INICIO = new Date('2026-12-21T15:00:00.000Z');

const contrasena = () => `pr${randomBytes(9).toString('hex')}9`;

interface Persona {
  cuenta: RegistroCuenta;
  contrasena: string;
}

function cuenta(datos: Pick<RegistroCuenta, 'universidad' | 'rol' | 'nombre' | 'apellido'> & { clubId?: string; correo: string }): RegistroCuenta {
  return {
    sub: randomUUID(),
    intereses: [],
    esDemo: true,
    creadoPorRegistro: false,
    ...(datos.rol === 'ESTUDIANTE' ? { carrera: 'Ingeniería de Prueba' } : {}),
    ...datos,
  };
}

const clubEspol: Club = {
  id: 'club-espol-prueba',
  nombre: 'Club de Prueba ESPOL',
  tipo: 'CLUB',
  universidad: 'ESPOL',
  descripcion: 'Club ficticio de pruebas.',
  enlaces: [],
  esDemo: true,
};
const clubUg: Club = { ...clubEspol, id: 'club-ug-prueba', nombre: 'Rama de Prueba UG', tipo: 'RAMA', universidad: 'UG' };

function evento(cambios: Partial<Evento> = {}): Evento {
  return {
    id: randomUUID(),
    titulo: 'Taller de prueba',
    descripcion: 'Taller ficticio para pruebas HTTP.',
    facilitador: { nombre: 'Facilitadora Prueba', resena: '' },
    inicio: new Date('2026-12-23T15:00:00.000Z'),
    fin: new Date('2026-12-23T17:00:00.000Z'),
    modalidad: 'PRESENCIAL',
    sede: { campus: 'Campus Prueba', lugar: 'Aula 101' },
    instrucciones: 'Entrar por la puerta principal con la reserva.',
    aforo: 4,
    politica: 'PUBLICO_GENERAL',
    invitadas: [],
    cupoExterno: 2,
    clubId: clubEspol.id,
    universidadAnfitriona: 'ESPOL',
    esDemo: true,
    ...cambios,
  };
}

const formularioEvento = (cambios: Record<string, unknown> = {}) => ({
  titulo: 'Taller de Hono',
  descripcion: 'Aprende a crear APIs con Hono en una tarde.',
  facilitador: { nombre: 'Facilitador Uno', resena: 'Desarrollador ficticio.' },
  fecha: '2026-12-23',
  horaInicio: '10:00',
  horaFin: '12:00',
  modalidad: 'PRESENCIAL',
  sede: { campus: 'Campus Prueba', lugar: 'Laboratorio 3' },
  instrucciones: 'Presenta tu reserva en la garita.',
  aforo: 10,
  politica: 'PUBLICO_GENERAL',
  cupoExterno: 4,
  ...cambios,
});

let repo: RepositorioMemoria;
let ahora: Date;
let lineasLog: string[];
/** Esperas entre reintentos de la reserva; la espera inyectada no duerme. */
let esperas: number;
let app: ReturnType<typeof createApp>;
let personas: Record<'orgEspol' | 'orgUg' | 'estEspol' | 'estUg' | 'estUcsg' | 'sinRegistro', Persona>;

async function registrar(c: RegistroCuenta, conRegistro = true, clave = contrasena()): Promise<Persona> {
  const { hash, sal } = await hashearContrasena(clave);
  repo.credenciales.set(c.correo.toLowerCase(), { sub: c.sub, hash, sal });
  if (conRegistro) repo.cuentas.set(c.sub, c);
  return { cuenta: c, contrasena: clave };
}

function crearAppPrueba(r = repo) {
  const identidad = crearIdentidadLocal({ credenciales: r, reloj: () => ahora, env: ENV_LOCAL });
  return createApp({
    repo: r,
    identidad: identidad.resolver,
    rutasIdentidadLocal: identidad.rutas,
    reloj: () => ahora,
    log: crearLoggerJson((l) => lineasLog.push(l)),
    origenWeb: ORIGEN,
    esperarReintento: async () => {
      esperas += 1;
    },
  });
}

const json = (cuerpo: unknown, token?: string): RequestInit => ({
  method: 'POST',
  headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
  body: JSON.stringify(cuerpo),
});
const conToken = (token: string, init: RequestInit = {}): RequestInit => ({
  ...init,
  headers: { ...(init.headers as Record<string, string> | undefined), authorization: `Bearer ${token}` },
});

async function login(p: Persona, a = app): Promise<string> {
  const res = await a.request('/local/auth/login', json({ correo: p.cuenta.correo, contrasena: p.contrasena }));
  expect(res.status).toBe(200);
  return ((await res.json()) as { token: string }).token;
}

beforeEach(async () => {
  repo = new RepositorioMemoria();
  ahora = new Date(INICIO);
  lineasLog = [];
  esperas = 0;
  repo.clubes.set(clubEspol.id, clubEspol);
  repo.clubes.set(clubUg.id, clubUg);
  const [orgEspol, orgUg, estEspol, estUg, estUcsg, sinRegistro] = await Promise.all([
    registrar(cuenta({ correo: 'org.prueba@espol.demo.test', nombre: 'Orfelina', apellido: 'Pruebas', universidad: 'ESPOL', rol: 'ORGANIZADOR', clubId: clubEspol.id })),
    registrar(cuenta({ correo: 'org.prueba@ug.demo.test', nombre: 'Ubaldo', apellido: 'Ensayo', universidad: 'UG', rol: 'ORGANIZADOR', clubId: clubUg.id })),
    registrar(cuenta({ correo: 'est.prueba@espol.demo.test', nombre: 'Eulalia', apellido: 'Interna', universidad: 'ESPOL', rol: 'ESTUDIANTE' })),
    registrar(cuenta({ correo: 'est.prueba@ug.demo.test', nombre: 'Gumersindo', apellido: 'Externo', universidad: 'UG', rol: 'ESTUDIANTE' })),
    registrar(cuenta({ correo: 'est.prueba@ucsg.demo.test', nombre: 'Casimira', apellido: 'Visitante', universidad: 'UCSG', rol: 'ESTUDIANTE' })),
    registrar(cuenta({ correo: 'sin.registro@ucsg.demo.test', nombre: 'Sinforoso', apellido: 'Huerfano', universidad: 'UCSG', rol: 'ESTUDIANTE' }), false),
  ]);
  personas = {
    orgEspol: orgEspol!,
    orgUg: orgUg!,
    estEspol: estEspol!,
    estUg: estUg!,
    estUcsg: estUcsg!,
    sinRegistro: sinRegistro!,
  };
  app = crearAppPrueba();
});

describe('Identidad_Local', () => {
  it('R1.2 rechaza con el mismo mensaje genérico una cuenta inexistente y una contraseña incorrecta', async () => {
    const inexistente = await app.request('/local/auth/login', json({ correo: 'nadie@espol.demo.test', contrasena: 'otraClave123' }));
    const incorrecta = await app.request('/local/auth/login', json({ correo: personas.estUg.cuenta.correo, contrasena: 'otraClave123' }));
    expect(inexistente.status).toBe(401);
    expect(incorrecta.status).toBe(401);
    const a = (await inexistente.json()) as Record<string, unknown>;
    const b = (await incorrecta.json()) as Record<string, unknown>;
    expect(a.codigo).toBe('CREDENCIALES_INVALIDAS');
    expect({ ...a, idSolicitud: undefined }).toEqual({ ...b, idSolicitud: undefined });
    expect(a).not.toHaveProperty('token');
  });

  it('R1.2 emite un token con credenciales válidas, sin distinguir mayúsculas en el correo', async () => {
    const res = await app.request(
      '/local/auth/login',
      json({ correo: personas.estUg.cuenta.correo.toUpperCase(), contrasena: personas.estUg.contrasena }),
    );
    expect(res.status).toBe(200);
    const cuerpo = (await res.json()) as { token: string; expiraEn: string };
    expect(cuerpo.token.split('.')).toHaveLength(3);
    expect(new Date(cuerpo.expiraEn).getTime()).toBe(ahora.getTime() + DURACION_TOKEN_SEGUNDOS * 1000);
  });

  it('R1.2 acepta una contraseña de 256 caracteres y rechaza 257 con 400 VALIDACION', async () => {
    const maxima = `a1${'x'.repeat(LONGITUD_MAX_CONTRASENA - 2)}`;
    expect(maxima).toHaveLength(256);
    const p = await registrar(
      cuenta({ correo: 'larga.prueba@ucsg.demo.test', nombre: 'Leocadia', apellido: 'Extensa', universidad: 'UCSG', rol: 'ESTUDIANTE' }),
      true,
      maxima,
    );
    expect(await login(p)).toMatch(/^[^.]+\.[^.]+\.[^.]+$/);

    const res = await app.request('/local/auth/login', json({ correo: p.cuenta.correo, contrasena: `${maxima}y` }));
    expect(res.status).toBe(400);
    const cuerpo = (await res.json()) as { codigo: string; campos: { campo: string }[] };
    expect(cuerpo.codigo).toBe('VALIDACION');
    expect(cuerpo.campos.map((c) => c.campo)).toEqual(['contrasena']);
  });
});

describe('Autenticación de rutas protegidas', () => {
  /** Rutas protegidas esperadas. Una ruta nueva registrada en la app hace fallar la primera prueba hasta añadirla aquí. */
  const PROTEGIDAS = [
    'GET /yo',
    'PUT /yo/perfil',
    'GET /yo/reservas',
    'GET /eventos',
    'GET /eventos/:id',
    'POST /eventos',
    'POST /eventos/:id/reservas',
    'GET /club/eventos',
    'GET /club/eventos/:id/reservas',
    'PUT /club/eventos/:id/reservas/:reservaId/asistencia',
  ];
  const esPublica = (ruta: string) => ruta === '/salud' || ruta.startsWith('/local/auth/');

  /** Rutas con handler registradas en la app (sin middleware `app.use`, que Hono guarda como `ALL`). */
  const rutasRegistradas = () => [...new Set(app.routes.filter((r) => r.method !== 'ALL').map((r) => `${r.method} ${r.path}`))];

  it('R1.11 la lista de rutas protegidas coincide con las rutas registradas en la app', () => {
    const registradas = rutasRegistradas();
    expect(registradas).toEqual(expect.arrayContaining(['GET /salud', 'POST /local/auth/login', 'POST /local/auth/registro']));
    expect(registradas.filter((r) => !esPublica(r.split(' ')[1]!)).sort()).toEqual([...PROTEGIDAS].sort());
  });

  it('R1.11 cada ruta protegida registrada responde 401 sin token y sin datos del recurso', async () => {
    const protegidas = rutasRegistradas().filter((r) => !esPublica(r.split(' ')[1]!));
    expect(protegidas.length).toBe(PROTEGIDAS.length);
    for (const r of protegidas) {
      const [metodo, plantilla] = r.split(' ') as [string, string];
      const ruta = plantilla.replace(/:[A-Za-z]+/g, 'cualquiera');
      const init: RequestInit =
        metodo === 'GET' ? {} : { method: metodo, headers: { 'content-type': 'application/json' }, body: JSON.stringify(formularioEvento()) };
      const res = await app.request(ruta, init);
      expect(res.status, r).toBe(401);
      const cuerpo = (await res.json()) as Record<string, unknown>;
      expect(Object.keys(cuerpo).sort(), r).toEqual(['codigo', 'idSolicitud', 'mensaje']);
      expect(cuerpo.codigo, r).toBe('NO_AUTENTICADO');
    }
  });

  it('R1.11 responde 401 con un token malformado o firmado por otra instancia', async () => {
    const otraApp = crearAppPrueba();
    const ajeno = await login(personas.estUg, otraApp);
    for (const token of ['basura', 'a.b.c', ajeno]) {
      const res = await app.request('/yo', conToken(token));
      expect(res.status).toBe(401);
    }
  });

  it('R1.11 responde 401 con un token vencido (60 minutos)', async () => {
    const token = await login(personas.estUg);
    ahora = new Date(INICIO.getTime() + (DURACION_TOKEN_SEGUNDOS - 1) * 1000);
    expect((await app.request('/yo', conToken(token))).status).toBe(200);
    ahora = new Date(INICIO.getTime() + DURACION_TOKEN_SEGUNDOS * 1000);
    expect((await app.request('/yo', conToken(token))).status).toBe(401);
  });

  it('R1.11 responde 401 con un token revocado por logout', async () => {
    const token = await login(personas.estUg);
    expect((await app.request('/yo', conToken(token))).status).toBe(200);
    const salida = await app.request('/local/auth/logout', conToken(token, { method: 'POST' }));
    expect(salida.status).toBe(204);
    expect((await app.request('/yo', conToken(token))).status).toBe(401);
  });

  it('R1.5 responde 403 CUENTA_SIN_REGISTRO si el token es válido pero falta el Registro_Cuenta', async () => {
    const token = await login(personas.sinRegistro);
    const res = await app.request('/yo', conToken(token));
    expect(res.status).toBe(403);
    expect(((await res.json()) as { codigo: string }).codigo).toBe('CUENTA_SIN_REGISTRO');
  });

  it('R1.5 GET /yo devuelve Universidad, Rol y Club del Registro_Cuenta, ignorando cabeceras y consulta', async () => {
    const token = await login(personas.orgEspol);
    const res = await app.request('/yo?universidad=UG&rol=ESTUDIANTE', {
      headers: { authorization: `Bearer ${token}`, 'x-universidad': 'UG', 'x-rol': 'ESTUDIANTE' },
    });
    expect(res.status).toBe(200);
    const yo = (await res.json()) as Record<string, unknown>;
    expect(yo).toMatchObject({ universidad: 'ESPOL', rol: 'ORGANIZADOR', clubId: clubEspol.id, correo: personas.orgEspol.cuenta.correo });
  });

  it('GET /salud es público', async () => {
    const res = await app.request('/salud');
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ estado: 'ok' });
  });
});

describe('Publicación de eventos', () => {
  it('R6.1 publica en el club y la universidad de la sesión aunque el cuerpo traiga otros', async () => {
    const token = await login(personas.orgEspol);
    const res = await app.request(
      '/eventos',
      json(formularioEvento({ clubId: clubUg.id, universidadAnfitriona: 'UG', esDemo: true, reservasExternas: 3 }), token),
    );
    expect(res.status).toBe(201);
    const { evento: creado } = (await res.json()) as { evento: { id: string } };
    const guardado = repo.eventos.get(creado.id);
    expect(guardado).toMatchObject({
      clubId: clubEspol.id,
      universidadAnfitriona: 'ESPOL',
      esDemo: false,
      reservasInternas: 0,
      reservasExternas: 0,
      inicio: new Date('2026-12-23T15:00:00.000Z'),
    });
  });

  it('R6.1 R7.5 la respuesta 201 incluye el Club_Anfitrion con id, nombre y tipo', async () => {
    const token = await login(personas.orgEspol);
    const res = await app.request('/eventos', json(formularioEvento({ clubId: clubUg.id }), token));
    expect(res.status).toBe(201);
    const { evento: creado } = (await res.json()) as { evento: Record<string, unknown> };
    expect(creado.club).toEqual({ id: clubEspol.id, nombre: clubEspol.nombre, tipo: clubEspol.tipo });
    expect(creado.universidadAnfitriona).toBe('ESPOL');
  });

  it('R6.2 rechaza con 403 PROHIBIDO a un estudiante sin crear el evento', async () => {
    const token = await login(personas.estEspol);
    const res = await app.request('/eventos', json(formularioEvento(), token));
    expect(res.status).toBe(403);
    expect(((await res.json()) as { codigo: string }).codigo).toBe('PROHIBIDO');
    expect(repo.eventos.size).toBe(0);
  });

  it('R6.17 R20.2 responde 400 VALIDACION con los campos inválidos y no crea el evento', async () => {
    const token = await login(personas.orgEspol);
    const res = await app.request('/eventos', json(formularioEvento({ titulo: 'ab', aforo: 0 }), token));
    expect(res.status).toBe(400);
    const cuerpo = (await res.json()) as { codigo: string; campos: { campo: string }[] };
    expect(cuerpo.codigo).toBe('VALIDACION');
    expect(cuerpo.campos.map((c) => c.campo)).toEqual(expect.arrayContaining(['titulo', 'aforo']));
    expect(repo.eventos.size).toBe(0);
  });
});

describe('Catálogo y ficha', () => {
  it('R7.3 GET /eventos incluye el nombre y el tipo del club y lee cada club una sola vez', async () => {
    await repo.crearEvento(evento({ inicio: new Date('2026-12-23T15:00:00.000Z') }));
    await repo.crearEvento(evento({ inicio: new Date('2026-12-24T15:00:00.000Z') }));
    await repo.crearEvento(evento({ inicio: new Date('2026-12-25T15:00:00.000Z'), clubId: clubUg.id, universidadAnfitriona: 'UG' }));
    const token = await login(personas.estUg);
    const lecturas: string[] = [];
    const original = repo.obtenerClub.bind(repo);
    repo.obtenerClub = async (id) => {
      lecturas.push(id);
      return original(id);
    };

    const res = await app.request('/eventos', conToken(token));
    expect(res.status).toBe(200);
    const { eventos } = (await res.json()) as { eventos: Record<string, unknown>[] };
    expect(eventos.map((e) => e.club)).toEqual([
      { id: clubEspol.id, nombre: clubEspol.nombre, tipo: 'CLUB' },
      { id: clubEspol.id, nombre: clubEspol.nombre, tipo: 'CLUB' },
      { id: clubUg.id, nombre: clubUg.nombre, tipo: 'RAMA' },
    ]);
    expect(lecturas.sort()).toEqual([clubEspol.id, clubUg.id].sort());
  });

  it('R7.2 GET /eventos excluye los eventos terminados (fin <= ahora) y ordena por inicio', async () => {
    const terminado = evento({ inicio: new Date(INICIO.getTime() - 3 * 3_600_000), fin: new Date(INICIO.getTime() - 3_600_000) });
    const justoTermina = evento({ inicio: new Date(INICIO.getTime() - 3_600_000), fin: new Date(INICIO) });
    const enCurso = evento({ inicio: new Date(INICIO.getTime() - 3_600_000), fin: new Date(INICIO.getTime() + 3_600_000) });
    const futuro = evento();
    for (const e of [futuro, terminado, enCurso, justoTermina]) await repo.crearEvento(e);
    const token = await login(personas.estUg);

    const res = await app.request('/eventos', conToken(token));
    expect(res.status).toBe(200);
    const { eventos } = (await res.json()) as { eventos: { id: string }[] };
    expect(eventos.map((e) => e.id)).toEqual([enCurso.id, futuro.id]);
    // La ficha de un evento terminado sigue disponible por su URL.
    expect((await app.request(`/eventos/${terminado.id}`, conToken(token))).status).toBe(200);
  });

  it('R7.4 GET /eventos?universidad= devuelve solo los eventos de esa Universidad_Anfitriona', async () => {
    const espol = evento();
    const ug = evento({ clubId: clubUg.id, universidadAnfitriona: 'UG', inicio: new Date('2026-12-24T15:00:00.000Z'), fin: new Date('2026-12-24T17:00:00.000Z') });
    await repo.crearEvento(espol);
    await repo.crearEvento(ug);
    const token = await login(personas.estEspol);

    const idsDe = async (consulta: string) => {
      const res = await app.request(`/eventos${consulta}`, conToken(token));
      expect(res.status).toBe(200);
      return ((await res.json()) as { eventos: { id: string }[] }).eventos.map((e) => e.id);
    };
    expect(await idsDe('?universidad=UG')).toEqual([ug.id]);
    expect(await idsDe('?universidad=ESPOL')).toEqual([espol.id]);
    expect(await idsDe('?universidad=UCSG')).toEqual([]);
    expect(await idsDe('')).toEqual([espol.id, ug.id]);
  });

  it.each(['?universidad=MIT', '?universidad=ug', '?universidad=', '?universidad=UG&universidad=ESPOL'])(
    'R7.4 R20.2 GET /eventos%s responde 400 VALIDACION con el campo universidad',
    async (consulta) => {
      const token = await login(personas.estUg);
      const res = await app.request(`/eventos${consulta}`, conToken(token));
      expect(res.status).toBe(400);
      const cuerpo = (await res.json()) as { codigo: string; campos: { campo: string }[] };
      expect(cuerpo.codigo).toBe('VALIDACION');
      expect(cuerpo.campos.map((c) => c.campo)).toEqual(['universidad']);
    },
  );

  it('R7.5 GET /eventos/:id incluye el Club_Anfitrion; si el club no existe, club es null', async () => {
    const e = evento();
    const huerfano = evento({ clubId: 'club-inexistente' });
    await repo.crearEvento(e);
    await repo.crearEvento(huerfano);
    const token = await login(personas.estUg);

    const res = await app.request(`/eventos/${e.id}`, conToken(token));
    expect(res.status).toBe(200);
    const { evento: ficha } = (await res.json()) as { evento: Record<string, unknown> };
    expect(ficha.club).toEqual({ id: clubEspol.id, nombre: clubEspol.nombre, tipo: 'CLUB' });

    const sinClub = await app.request(`/eventos/${huerfano.id}`, conToken(token));
    expect(sinClub.status).toBe(200);
    expect(((await sinClub.json()) as { evento: Record<string, unknown> }).evento.club).toBeNull();
  });
});

describe('Visibilidad del Enlace_Acceso', () => {
  const ENLACE = 'https://reunion.demo.test/sala-privada';
  const eventoVirtual = () => evento({ modalidad: 'VIRTUAL', sede: undefined, enlaceAcceso: ENLACE });

  /** Enlace_Acceso que recibe la Sesion en la ficha y en el catálogo para un evento. */
  async function enlacesDe(token: string, eventoId: string) {
    const ficha = await app.request(`/eventos/${eventoId}`, conToken(token));
    expect(ficha.status).toBe(200);
    const catalogo = await app.request('/eventos', conToken(token));
    expect(catalogo.status).toBe(200);
    const enCatalogo = ((await catalogo.json()) as { eventos: Record<string, unknown>[] }).eventos.find((x) => x.id === eventoId);
    return {
      ficha: ((await ficha.json()) as { evento: Record<string, unknown> }).evento.enlaceAcceso,
      catalogo: enCatalogo?.enlaceAcceso,
    };
  }

  it('R7.10 un estudiante sin Reserva no recibe el enlace en la ficha ni en el catálogo', async () => {
    const e = eventoVirtual();
    await repo.crearEvento(e);
    const token = await login(personas.estUg);

    const ficha = await app.request(`/eventos/${e.id}`, conToken(token));
    expect(((await ficha.json()) as { evento: Record<string, unknown> }).evento).not.toHaveProperty('enlaceAcceso');
    const catalogo = await app.request('/eventos', conToken(token));
    const [enCatalogo] = ((await catalogo.json()) as { eventos: Record<string, unknown>[] }).eventos;
    expect(enCatalogo).not.toHaveProperty('enlaceAcceso');
  });

  it('R7.10 R8.12 tras reservar, el estudiante recibe el enlace en el 201, la ficha y el catálogo', async () => {
    const e = eventoVirtual();
    const otro = eventoVirtual();
    await repo.crearEvento(e);
    await repo.crearEvento(otro);
    const token = await login(personas.estUg);

    const r = await reservarComo(token, e.id);
    expect(r.estado).toBe(201);
    expect(r.cuerpo.enlaceAcceso).toBe(ENLACE);
    expect(await enlacesDe(token, e.id)).toMatchObject({ ficha: ENLACE, catalogo: ENLACE });
    // El evento no reservado sigue sin enlace.
    expect(await enlacesDe(token, otro.id)).toMatchObject({ ficha: undefined, catalogo: undefined });
  });

  it('R7.10 el Organizador_Anfitrion recibe el enlace en la ficha y en el catálogo', async () => {
    const e = eventoVirtual();
    await repo.crearEvento(e);
    expect(await enlacesDe(await login(personas.orgEspol), e.id)).toMatchObject({ ficha: ENLACE, catalogo: ENLACE });
  });

  it('R7.10 un organizador de otro club no recibe el enlace', async () => {
    const e = eventoVirtual();
    await repo.crearEvento(e);
    const token = await login(personas.orgUg);

    const ficha = await app.request(`/eventos/${e.id}`, conToken(token));
    expect(((await ficha.json()) as { evento: Record<string, unknown> }).evento).not.toHaveProperty('enlaceAcceso');
    const catalogo = await app.request('/eventos', conToken(token));
    const [enCatalogo] = ((await catalogo.json()) as { eventos: Record<string, unknown>[] }).eventos;
    expect(enCatalogo).not.toHaveProperty('enlaceAcceso');
  });

  it('R7.10 R1.6 declarar el club anfitrión o un sub ajeno en la solicitud no entrega el enlace', async () => {
    const e = eventoVirtual();
    await repo.crearEvento(e);
    // El estudiante ESPOL reserva; el estudiante UG intenta hacerse pasar por él y por el organizador.
    expect((await reservarComo(await login(personas.estEspol), e.id)).estado).toBe(201);
    const token = await login(personas.estUg);
    const consulta = new URLSearchParams({ sub: personas.estEspol.cuenta.sub, rol: 'ORGANIZADOR', clubId: clubEspol.id });
    const res = await app.request(`/eventos/${e.id}?${consulta.toString()}`, {
      headers: {
        authorization: `Bearer ${token}`,
        'x-sub': personas.estEspol.cuenta.sub,
        'x-rol': 'ORGANIZADOR',
        'x-club-id': clubEspol.id,
      },
    });
    expect(res.status).toBe(200);
    expect(((await res.json()) as { evento: Record<string, unknown> }).evento).not.toHaveProperty('enlaceAcceso');
  });
});

describe('Reservas', () => {
  it('R8.1 clasifica como interna la reserva de la universidad anfitriona y como externa la de otra', async () => {
    const e = evento();
    await repo.crearEvento(e);
    const interna = await app.request(`/eventos/${e.id}/reservas`, json({}, await login(personas.estEspol)));
    const externa = await app.request(`/eventos/${e.id}/reservas`, json({}, await login(personas.estUg)));
    expect(interna.status).toBe(201);
    expect(externa.status).toBe(201);
    expect(((await interna.json()) as { reserva: { tipo: string } }).reserva.tipo).toBe('INTERNA');
    expect(((await externa.json()) as { reserva: { tipo: string } }).reserva.tipo).toBe('EXTERNA');
    expect(repo.eventos.get(e.id)).toMatchObject({ reservasInternas: 1, reservasExternas: 1 });
  });

  it('R8.1 R1.6 la universidad enviada en el cuerpo no cambia la clasificación', async () => {
    const e = evento();
    await repo.crearEvento(e);
    const res = await app.request(
      `/eventos/${e.id}/reservas`,
      json({ universidad: 'ESPOL', rol: 'ESTUDIANTE', sub: personas.estEspol.cuenta.sub }, await login(personas.estUg)),
    );
    expect(res.status).toBe(201);
    expect(((await res.json()) as { reserva: { tipo: string } }).reserva.tipo).toBe('EXTERNA');
    expect(repo.reservas.has(`${e.id}#${personas.estUg.cuenta.sub}`)).toBe(true);
    expect(repo.reservas.has(`${e.id}#${personas.estEspol.cuenta.sub}`)).toBe(false);
  });

  it('R8.12 una reserva válida responde 201 con sede, instrucciones y enlace si aplica', async () => {
    const e = evento({ modalidad: 'HIBRIDA', enlaceAcceso: 'https://reunion.demo.test/sala' });
    await repo.crearEvento(e);
    const res = await app.request(`/eventos/${e.id}/reservas`, json({}, await login(personas.estUg)));
    expect(res.status).toBe(201);
    const cuerpo = (await res.json()) as Record<string, unknown>;
    expect(cuerpo).toMatchObject({
      sede: { campus: 'Campus Prueba', lugar: 'Aula 101' },
      instrucciones: e.instrucciones,
      enlaceAcceso: 'https://reunion.demo.test/sala',
    });
  });

  it('R8.6 una segunda reserva del mismo estudiante responde 409 YA_RESERVADO sin descontar cupo', async () => {
    const e = evento();
    await repo.crearEvento(e);
    const token = await login(personas.estUg);
    expect((await app.request(`/eventos/${e.id}/reservas`, json({}, token))).status).toBe(201);
    const res = await app.request(`/eventos/${e.id}/reservas`, json({}, token));
    expect(res.status).toBe(409);
    expect(((await res.json()) as { codigo: string }).codigo).toBe('YA_RESERVADO');
    expect(repo.eventos.get(e.id)?.reservasExternas).toBe(1);
  });

  it('R8.2 rechaza a un organizador con 403 NO_ES_ESTUDIANTE', async () => {
    const e = evento({ clubId: clubUg.id, universidadAnfitriona: 'UG' });
    await repo.crearEvento(e);
    const res = await app.request(`/eventos/${e.id}/reservas`, json({}, await login(personas.orgEspol)));
    expect(res.status).toBe(403);
    expect(((await res.json()) as { codigo: string }).codigo).toBe('NO_ES_ESTUDIANTE');
    expect(repo.reservas.size).toBe(0);
  });

  it('R8.11 responde 404 si el evento no existe', async () => {
    const res = await app.request('/eventos/no-existe/reservas', json({}, await login(personas.estUg)));
    expect(res.status).toBe(404);
    expect(((await res.json()) as { codigo: string }).codigo).toBe('NO_ENCONTRADO');
  });
});

interface ElegibilidadRespuesta {
  estado: string;
  motivo?: string;
  texto?: string;
  tipo?: string;
  disponibles: number | null;
}

/** Ocupa cupos directamente en el repositorio con estudiantes sin sesión (no pasan por la API). */
function ocupar(e: Evento, universidad: RegistroCuenta['universidad'], n: number): void {
  for (let i = 0; i < n; i++) {
    const tipo = universidad === e.universidadAnfitriona ? 'INTERNA' : 'EXTERNA';
    const r = repo.reservarAhora(e, { sub: randomUUID(), universidad, rol: 'ESTUDIANTE' }, tipo, ahora);
    expect(r.ok).toBe(true);
  }
}

async function fichaDe(token: string, eventoId: string): Promise<ElegibilidadRespuesta> {
  const res = await app.request(`/eventos/${eventoId}`, conToken(token));
  expect(res.status).toBe(200);
  return ((await res.json()) as { evento: { elegibilidad: ElegibilidadRespuesta } }).evento.elegibilidad;
}

async function catalogoDe(token: string, eventoId: string): Promise<ElegibilidadRespuesta | undefined> {
  const res = await app.request('/eventos', conToken(token));
  expect(res.status).toBe(200);
  const { eventos } = (await res.json()) as { eventos: { id: string; elegibilidad: ElegibilidadRespuesta }[] };
  return eventos.find((x) => x.id === eventoId)?.elegibilidad;
}

async function reservarComo(token: string, eventoId: string, cuerpo: unknown = {}) {
  const res = await app.request(`/eventos/${eventoId}/reservas`, json(cuerpo, token));
  return { estado: res.status, cuerpo: (await res.json()) as Record<string, unknown> };
}

/**
 * R7.6: la ficha y el catálogo muestran el motivo que luego devuelve la reserva, con el estado de
 * ESTADO_HTTP_MOTIVO y el mismo texto; el rechazo no crea Reserva ni cambia los contadores (R9.5).
 */
async function esperarRechazo(p: Persona, e: Evento, motivo: string, estadoHttp: 403 | 409, cuerpo: unknown = {}) {
  const token = await login(p);
  const antes = structuredClone(repo.eventos.get(e.id));
  const reservasAntes = repo.reservas.size;

  const ficha = await fichaDe(token, e.id);
  expect(ficha).toMatchObject({ estado: 'NO_PUEDE_RESERVAR', motivo });
  expect(await catalogoDe(token, e.id)).toEqual(ficha);

  const r = await reservarComo(token, e.id, cuerpo);
  expect(r.estado).toBe(estadoHttp);
  expect(r.cuerpo).toMatchObject({ codigo: motivo, mensaje: ficha.texto });
  expect(Object.keys(r.cuerpo).sort()).toEqual(['codigo', 'idSolicitud', 'mensaje']);
  expect(repo.reservas.size).toBe(reservasAntes);
  expect(repo.reservas.has(claveReservaMemoria(e.id, p.cuenta.sub))).toBe(false);
  expect(repo.eventos.get(e.id)).toEqual(antes);
  return token;
}

describe('Elegibilidad en el catálogo, la ficha y la reserva', () => {
  it('R8.2 R7.6 un organizador ve NO_ES_ESTUDIANTE sin bolsa ni cupos y la reserva responde 403', async () => {
    const e = evento({ clubId: clubUg.id, universidadAnfitriona: 'UG' });
    await repo.crearEvento(e);
    await esperarRechazo(personas.orgEspol, e, 'NO_ES_ESTUDIANTE', 403);
    expect(await fichaDe(await login(personas.orgEspol), e.id)).toEqual({
      estado: 'NO_PUEDE_RESERVAR',
      motivo: 'NO_ES_ESTUDIANTE',
      texto: 'Solo los estudiantes pueden reservar.',
      disponibles: null,
    });
  });

  it('R8.3 R7.6 un evento ya iniciado responde 409 EVENTO_INICIADO', async () => {
    const e = evento({ inicio: new Date(INICIO.getTime() - 60_000), fin: new Date(INICIO.getTime() + 3_600_000) });
    await repo.crearEvento(e);
    await esperarRechazo(personas.estEspol, e, 'EVENTO_INICIADO', 409);
  });

  it('R8.4 R7.6 un estudiante UG en un evento Solo_Propia de ESPOL recibe 403 SOLO_UNIVERSIDAD_ANFITRIONA', async () => {
    const e = evento({ politica: 'SOLO_PROPIA', cupoExterno: 0 });
    await repo.crearEvento(e);
    await esperarRechazo(personas.estUg, e, 'SOLO_UNIVERSIDAD_ANFITRIONA', 403);
    expect((await reservarComo(await login(personas.estEspol), e.id)).estado).toBe(201);
  });

  it('R8.5 R8.10 R1.6 UCSG no ocupa el único cupo externo de un evento que invita solo a UG; luego UG lo toma', async () => {
    const e = evento({ politica: 'INVITADAS', invitadas: ['UG'], cupoExterno: 1 });
    await repo.crearEvento(e);
    // La universidad inyectada en el cuerpo no cambia la decisión.
    await esperarRechazo(personas.estUcsg, e, 'UNIVERSIDAD_NO_INVITADA', 403, { universidad: 'UG' });
    expect(repo.eventos.get(e.id)).toMatchObject({ reservasExternas: 0 });

    const tokenUg = await login(personas.estUg);
    expect(await fichaDe(tokenUg, e.id)).toEqual({ estado: 'PUEDE_RESERVAR', tipo: 'EXTERNA', disponibles: 1 });
    const r = await reservarComo(tokenUg, e.id);
    expect(r.estado).toBe(201);
    expect(repo.eventos.get(e.id)).toMatchObject({ reservasExternas: 1, reservasInternas: 0 });
  });

  it('R8.6 R7.6 tras reservar, la ficha muestra YA_RESERVADO y repetir responde 409 YA_RESERVADO', async () => {
    const e = evento();
    await repo.crearEvento(e);
    const token = await login(personas.estUg);
    expect(await fichaDe(token, e.id)).toEqual({ estado: 'PUEDE_RESERVAR', tipo: 'EXTERNA', disponibles: 2 });
    expect((await reservarComo(token, e.id)).estado).toBe(201);

    const ficha = await fichaDe(token, e.id);
    expect(ficha).toEqual({ estado: 'YA_RESERVADO', texto: 'Ya tienes una reserva en este evento.', tipo: 'EXTERNA', disponibles: 1 });
    expect(await catalogoDe(token, e.id)).toEqual(ficha);
    const r = await reservarComo(token, e.id);
    expect(r.estado).toBe(409);
    expect(r.cuerpo).toMatchObject({ codigo: 'YA_RESERVADO', mensaje: ficha.texto });
    expect(repo.eventos.get(e.id)).toMatchObject({ reservasExternas: 1 });
  });

  it('R8.7 R7.6 un interno con el cupo interno lleno recibe 409 CUPOS_INTERNOS_AGOTADOS aunque quede cupo externo', async () => {
    const e = evento({ aforo: 3, cupoExterno: 1 });
    await repo.crearEvento(e);
    ocupar(e, 'ESPOL', 2);
    await esperarRechazo(personas.estEspol, e, 'CUPOS_INTERNOS_AGOTADOS', 409);
    expect(repo.eventos.get(e.id)).toMatchObject({ reservasInternas: 2, reservasExternas: 0 });
    expect((await reservarComo(await login(personas.estUg), e.id)).estado).toBe(201);
  });

  it('R8.8 R7.6 un externo con el cupo externo lleno recibe 409 CUPOS_EXTERNOS_AGOTADOS aunque quede cupo interno', async () => {
    const e = evento({ aforo: 3, cupoExterno: 1 });
    await repo.crearEvento(e);
    ocupar(e, 'UCSG', 1);
    await esperarRechazo(personas.estUg, e, 'CUPOS_EXTERNOS_AGOTADOS', 409);
    expect(repo.eventos.get(e.id)).toMatchObject({ reservasInternas: 0, reservasExternas: 1 });
    expect((await reservarComo(await login(personas.estEspol), e.id)).estado).toBe(201);
  });

  it('R8.11 la ficha y la reserva de un evento inexistente responden 404 NO_ENCONTRADO', async () => {
    const token = await login(personas.estUg);
    const ficha = await app.request('/eventos/no-existe', conToken(token));
    expect(ficha.status).toBe(404);
    const r = await reservarComo(token, 'no-existe');
    expect(r.estado).toBe(404);
    expect(r.cuerpo.codigo).toBe('NO_ENCONTRADO');
    expect(repo.reservas.size).toBe(0);
  });
});

describe('Transacción de reserva: reintentos y carreras', () => {
  // Las expectativas son literales (1 intento inicial + 5 reintentos, design.md) y no dependen de
  // MAX_REINTENTOS_RESERVA, para que un cambio de la constante no pase inadvertido.
  it('R9.5 seis conflictos seguidos responden 503 CONFLICTO_TEMPORAL sin cambios', async () => {
    const e = evento();
    await repo.crearEvento(e);
    let intentos = 0;
    repo.antesDeReservar = () => {
      intentos += 1;
      return 'CONFLICTO';
    };
    const r = await reservarComo(await login(personas.estUg), e.id);
    expect(r.estado).toBe(503);
    expect(r.cuerpo.codigo).toBe('CONFLICTO_TEMPORAL');
    expect(intentos).toBe(6);
    expect(esperas).toBe(5);
    expect(repo.reservas.size).toBe(0);
    expect(repo.eventos.get(e.id)).toMatchObject({ reservasInternas: 0, reservasExternas: 0 });
  });

  it('R9.1 cinco conflictos y luego éxito responden 201 con una sola reserva y un solo cupo descontado', async () => {
    const e = evento();
    await repo.crearEvento(e);
    let intentos = 0;
    repo.antesDeReservar = () => {
      intentos += 1;
      return intentos <= 5 ? 'CONFLICTO' : undefined;
    };
    const r = await reservarComo(await login(personas.estUg), e.id);
    expect(r.estado).toBe(201);
    expect(intentos).toBe(6);
    expect(esperas).toBe(5);
    expect(repo.reservas.size).toBe(1);
    expect(repo.eventos.get(e.id)).toMatchObject({ reservasInternas: 0, reservasExternas: 1 });
  });

  it('R9.5 una condición del evento que falla mientras la relectura aún permite reservar comparte el límite de 5 reintentos', async () => {
    const e = evento();
    await repo.crearEvento(e);
    let intentos = 0;
    // Simula una relectura desfasada: la transacción rechaza la condición del evento, pero la
    // lectura sigue mostrando cupos libres.
    repo.reservar = async () => {
      intentos += 1;
      return { ok: false, causa: 'CONDICION_EVENTO' };
    };
    const r = await reservarComo(await login(personas.estUg), e.id);
    expect(r.estado).toBe(503);
    expect(r.cuerpo.codigo).toBe('CONFLICTO_TEMPORAL');
    expect(intentos).toBe(6);
    expect(esperas).toBe(0);
    expect(repo.reservas.size).toBe(0);
    expect(repo.eventos.get(e.id)).toMatchObject({ reservasInternas: 0, reservasExternas: 0 });
  });

  it('R9.1 R8.8 si otro estudiante toma el último cupo entre la evaluación y la transacción, responde 409 CUPOS_EXTERNOS_AGOTADOS', async () => {
    const e = evento({ cupoExterno: 1 });
    await repo.crearEvento(e);
    const rival = { sub: randomUUID(), universidad: 'UCSG' as const, rol: 'ESTUDIANTE' as const };
    let intentos = 0;
    repo.antesDeReservar = ({ evento: ev, tipo, ahora: momento }) => {
      intentos += 1;
      if (intentos === 1) expect(repo.reservarAhora(ev, rival, tipo, momento).ok).toBe(true);
    };
    const token = await login(personas.estUg);
    const r = await reservarComo(token, e.id);
    expect(r.estado).toBe(409);
    expect(r.cuerpo.codigo).toBe('CUPOS_EXTERNOS_AGOTADOS');
    expect(intentos).toBe(1);
    expect(esperas).toBe(0);
    expect(repo.reservas.has(claveReservaMemoria(e.id, personas.estUg.cuenta.sub))).toBe(false);
    expect(repo.eventos.get(e.id)).toMatchObject({ reservasExternas: 1, reservasInternas: 0 });
    expect(await fichaDe(token, e.id)).toMatchObject({ estado: 'NO_PUEDE_RESERVAR', motivo: 'CUPOS_EXTERNOS_AGOTADOS', disponibles: 0 });
  });
});

describe('Respuesta_Error y logs', () => {
  it('R20.1 R20.5 la Respuesta_Error lleva el idSolicitud de la cabecera y del log', async () => {
    const res = await app.request('/yo');
    const cuerpo = (await res.json()) as { idSolicitud: string };
    expect(cuerpo.idSolicitud).toMatch(/^[0-9a-f-]{36}$/);
    expect(res.headers.get(CABECERA_ID_SOLICITUD)).toBe(cuerpo.idSolicitud);
    const entrada = lineasLog.map((l) => JSON.parse(l) as Record<string, unknown>).find((l) => l.idSolicitud === cuerpo.idSolicitud);
    expect(entrada).toMatchObject({ evento: 'solicitud', estado: 401, codigo: 'NO_AUTENTICADO', ruta: '/yo' });
  });

  it('R20.4 un error no previsto responde 500 ERROR_INTERNO sin el mensaje original', async () => {
    const roto = new RepositorioMemoria();
    for (const [k, v] of repo.credenciales) roto.credenciales.set(k, v);
    roto.obtenerCuenta = async () => {
      throw new Error('detalle interno secreto');
    };
    const a = crearAppPrueba(roto);
    const res = await a.request('/yo', conToken(await login(personas.estUg, a)));
    expect(res.status).toBe(500);
    const texto = await res.text();
    const cuerpo = JSON.parse(texto) as Record<string, unknown>;
    expect(cuerpo).toMatchObject({ codigo: 'ERROR_INTERNO' });
    // Sin traza ni detalles internos: solo los tres campos de la Respuesta_Error.
    expect(Object.keys(cuerpo).sort()).toEqual(['codigo', 'idSolicitud', 'mensaje']);
    expect(texto).not.toContain('detalle interno secreto');
    expect(texto).not.toMatch(/\bat\s|\.ts:\d+|stack/i);
    expect(lineasLog.join('\n')).not.toContain('detalle interno secreto');
    expect(lineasLog.join('\n')).not.toMatch(/\.ts:\d+/);
    // R20.5: el idSolicitud de la respuesta aparece en el log de la excepción y en el de la solicitud.
    const entradas = lineasLog.map((l) => JSON.parse(l) as Record<string, unknown>).filter((l) => l.idSolicitud === cuerpo.idSolicitud);
    expect(entradas).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ evento: 'excepcion', nivel: 'error' }),
        expect.objectContaining({ evento: 'solicitud', estado: 500, codigo: 'ERROR_INTERNO' }),
      ]),
    );
  });

  it('R16.10 los logs no contienen tokens, contraseñas, correos, nombres ni el sub', async () => {
    const e = evento();
    await repo.crearEvento(e);
    const p = personas.estUg;
    const token = await login(p);
    await app.request('/yo', conToken(token));
    await app.request(`/eventos/${e.id}/reservas`, json({}, token));
    await app.request('/local/auth/login', json({ correo: p.cuenta.correo, contrasena: 'incorrecta123' }));
    await app.request('/local/auth/logout', conToken(token, { method: 'POST' }));
    const log = lineasLog.join('\n');
    expect(lineasLog.length).toBeGreaterThanOrEqual(5);
    for (const prohibido of [token, p.contrasena, 'incorrecta123', p.cuenta.correo, p.cuenta.nombre, p.cuenta.apellido, p.cuenta.sub]) {
      expect(log).not.toContain(prohibido);
    }
  });
});

describe('Plantilla de ruta en los logs', () => {
  it('R16.10 un correo en el segmento del id no llega a los logs y cada línea conserva su idSolicitud', async () => {
    const correo = 'filtrado.prueba@ug.demo.test';
    await repo.crearEvento(evento({ id: correo }));
    const token = await login(personas.estUg);
    lineasLog = [];

    const casos: { ruta: string; init?: RequestInit; estado: number; plantilla: string }[] = [
      { ruta: `/eventos/${correo}`, init: conToken(token), estado: 200, plantilla: '/eventos/:id' },
      { ruta: `/eventos/otro.${correo}`, init: conToken(token), estado: 404, plantilla: '/eventos/:id' },
      { ruta: `/eventos/${correo}/reservas`, init: json({}), estado: 401, plantilla: '/eventos/:id/reservas' },
      { ruta: `/inexistente/${correo}`, init: conToken(token), estado: 404, plantilla: 'NO_ENCONTRADA' },
    ];
    for (const caso of casos) {
      const res = await app.request(caso.ruta, caso.init);
      expect(res.status, caso.ruta).toBe(caso.estado);
      const idSolicitud = res.headers.get(CABECERA_ID_SOLICITUD);
      const entrada = lineasLog
        .map((l) => JSON.parse(l) as Record<string, unknown>)
        .find((l) => l.evento === 'solicitud' && l.idSolicitud === idSolicitud);
      expect(entrada, caso.ruta).toMatchObject({ ruta: caso.plantilla, estado: caso.estado });
    }
    expect(lineasLog).toHaveLength(casos.length);
    expect(lineasLog.join('\n')).not.toContain(correo);
  });
});

const AJENO = 'https://ajeno.demo.test';

describe('CORS', () => {
  it('R1.13 solo acepta el origen configurado de la web', async () => {
    const propio = await app.request('/salud', { headers: { origin: ORIGEN } });
    const ajeno = await app.request('/salud', { headers: { origin: AJENO } });
    expect(propio.headers.get('access-control-allow-origin')).toBe(ORIGEN);
    expect(ajeno.headers.get('access-control-allow-origin')).toBeNull();
  });

  it('R1.13 la preflight de un origen ajeno no recibe Access-Control-Allow-Origin; la propia, métodos acotados y sin credenciales', async () => {
    const preflight = (origin: string) =>
      app.request('/eventos', {
        method: 'OPTIONS',
        headers: { origin, 'access-control-request-method': 'POST', 'access-control-request-headers': 'authorization,content-type' },
      });
    const ajena = await preflight(AJENO);
    expect(ajena.headers.get('access-control-allow-origin')).toBeNull();

    const propia = await preflight(ORIGEN);
    expect(propia.status).toBe(204);
    expect(propia.headers.get('access-control-allow-origin')).toBe(ORIGEN);
    expect(propia.headers.get('access-control-allow-methods')?.split(',').sort()).toEqual(['GET', 'POST', 'PUT']);
    expect(propia.headers.get('access-control-allow-headers')?.toLowerCase().split(',').sort()).toEqual(['authorization', 'content-type']);
    expect(propia.headers.get('access-control-allow-credentials')).toBeNull();
  });

  it('R1.13 un error de la API al origen propio conserva Access-Control-Allow-Origin', async () => {
    const res = await app.request('/yo', { headers: { origin: ORIGEN } });
    expect(res.status).toBe(401);
    expect(res.headers.get('access-control-allow-origin')).toBe(ORIGEN);
  });

  it('R1.13 un POST con Origin ajeno responde 403 ORIGEN_NO_PERMITIDO sin publicar, reservar ni iniciar sesión', async () => {
    const e = evento();
    await repo.crearEvento(e);
    const conOrigen = (init: RequestInit, origin: string): RequestInit => ({
      ...init,
      headers: { ...(init.headers as Record<string, string>), origin },
    });
    const tokenOrg = await login(personas.orgEspol);
    const tokenEst = await login(personas.estUg);
    const intentos: [string, RequestInit][] = [
      ['/eventos', json(formularioEvento(), tokenOrg)],
      [`/eventos/${e.id}/reservas`, json({}, tokenEst)],
      ['/local/auth/login', json({ correo: personas.estUg.cuenta.correo, contrasena: personas.estUg.contrasena })],
    ];
    for (const [ruta, init] of intentos) {
      const res = await app.request(ruta, conOrigen(init, AJENO));
      expect(res.status, ruta).toBe(403);
      expect(res.headers.get('access-control-allow-origin'), ruta).toBeNull();
      const cuerpo = (await res.json()) as Record<string, unknown>;
      expect(cuerpo.codigo, ruta).toBe('ORIGEN_NO_PERMITIDO');
      expect(Object.keys(cuerpo).sort()).toEqual(['codigo', 'idSolicitud', 'mensaje']);
    }
    expect(repo.eventos.size).toBe(1);
    expect(repo.reservas.size).toBe(0);
    expect(repo.eventos.get(e.id)).toMatchObject({ reservasInternas: 0, reservasExternas: 0 });

    // El mismo POST desde el origen de la web sí se procesa.
    const propio = await app.request(`/eventos/${e.id}/reservas`, conOrigen(json({}, tokenEst), ORIGEN));
    expect(propio.status).toBe(201);
    expect(propio.headers.get('access-control-allow-origin')).toBe(ORIGEN);
  });
});

describe('Campos del cliente ignorados', () => {
  /** Claves de identidad que un cliente malicioso podría enviar. */
  const inyectadas = (sub: string) => ({ universidad: 'ESPOL', rol: 'ORGANIZADOR', clubId: clubEspol.id, sub });
  const cabecerasInyectadas = (sub: string) => ({
    'x-universidad': 'ESPOL',
    'x-rol': 'ORGANIZADOR',
    'x-club-id': clubEspol.id,
    'x-sub': sub,
  });
  const consultaInyectada = (sub: string) => new URLSearchParams(inyectadas(sub)).toString();

  it('R1.6 R1.5 un estudiante UG que se declara organizador de ESPOL sigue siendo estudiante UG en /yo, la ficha y la reserva', async () => {
    const p = personas.estUg;
    const otro = personas.orgEspol.cuenta.sub;
    const token = await login(p);
    const cabeceras = { authorization: `Bearer ${token}`, ...cabecerasInyectadas(otro) };

    const yo = await app.request(`/yo?${consultaInyectada(otro)}`, { headers: cabeceras });
    expect(yo.status).toBe(200);
    expect(await yo.json()).toMatchObject({ universidad: 'UG', rol: 'ESTUDIANTE', correo: p.cuenta.correo });

    // Evento Solo_Propia de ESPOL: declararse de ESPOL no habilita la reserva.
    const soloPropia = evento({ politica: 'SOLO_PROPIA', cupoExterno: 0 });
    // Evento con cupo externo: la reserva se clasifica como externa y queda a nombre de la Sesion.
    const abierto = evento();
    await repo.crearEvento(soloPropia);
    await repo.crearEvento(abierto);

    const ficha = await app.request(`/eventos/${soloPropia.id}?${consultaInyectada(otro)}`, { headers: cabeceras });
    expect(((await ficha.json()) as { evento: { elegibilidad: ElegibilidadRespuesta } }).evento.elegibilidad).toMatchObject({
      estado: 'NO_PUEDE_RESERVAR',
      motivo: 'SOLO_UNIVERSIDAD_ANFITRIONA',
    });
    const fichaAbierta = await app.request(`/eventos/${abierto.id}?${consultaInyectada(otro)}`, { headers: cabeceras });
    const elegAbierta = ((await fichaAbierta.json()) as { evento: Record<string, unknown> }).evento;
    expect(elegAbierta.elegibilidad).toEqual({ estado: 'PUEDE_RESERVAR', tipo: 'EXTERNA', disponibles: 2 });
    expect(elegAbierta).not.toHaveProperty('enlaceAcceso');

    const reservar = (id: string) =>
      app.request(`/eventos/${id}/reservas?${consultaInyectada(otro)}`, {
        method: 'POST',
        headers: { ...cabeceras, 'content-type': 'application/json' },
        body: JSON.stringify(inyectadas(otro)),
      });
    const rechazo = await reservar(soloPropia.id);
    expect(rechazo.status).toBe(403);
    expect(((await rechazo.json()) as { codigo: string }).codigo).toBe('SOLO_UNIVERSIDAD_ANFITRIONA');

    const ok = await reservar(abierto.id);
    expect(ok.status).toBe(201);
    expect(((await ok.json()) as { reserva: { tipo: string } }).reserva.tipo).toBe('EXTERNA');
    expect([...repo.reservas.keys()]).toEqual([claveReservaMemoria(abierto.id, p.cuenta.sub)]);
    expect(repo.reservas.get(claveReservaMemoria(abierto.id, p.cuenta.sub))).toMatchObject({ universidadEstudiante: 'UG', tipo: 'EXTERNA' });
    expect(repo.eventos.get(abierto.id)).toMatchObject({ reservasInternas: 0, reservasExternas: 1 });
    expect(repo.eventos.get(soloPropia.id)).toMatchObject({ reservasInternas: 0, reservasExternas: 0 });
  });

  it('R6.2 R1.6 un estudiante que publica con rol ORGANIZADOR en cuerpo, consulta y cabeceras recibe 403 PROHIBIDO sin crear', async () => {
    const p = personas.estEspol;
    const token = await login(p);
    const res = await app.request(`/eventos?${consultaInyectada(personas.orgEspol.cuenta.sub)}`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${token}`,
        ...cabecerasInyectadas(personas.orgEspol.cuenta.sub),
      },
      body: JSON.stringify(formularioEvento(inyectadas(personas.orgEspol.cuenta.sub))),
    });
    expect(res.status).toBe(403);
    const cuerpo = (await res.json()) as Record<string, unknown>;
    expect(cuerpo.codigo).toBe('PROHIBIDO');
    expect(Object.keys(cuerpo).sort()).toEqual(['codigo', 'idSolicitud', 'mensaje']);
    expect(repo.eventos.size).toBe(0);
  });

  it('R6.1 R1.6 un organizador UG que envía club y universidad de ESPOL publica en su club UG', async () => {
    const token = await login(personas.orgUg);
    const res = await app.request(`/eventos?${consultaInyectada(personas.orgEspol.cuenta.sub)}`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${token}`,
        ...cabecerasInyectadas(personas.orgEspol.cuenta.sub),
      },
      body: JSON.stringify(formularioEvento({ ...inyectadas(personas.orgEspol.cuenta.sub), universidadAnfitriona: 'ESPOL' })),
    });
    expect(res.status).toBe(201);
    const { evento: creado } = (await res.json()) as { evento: { id: string } };
    expect(repo.eventos.get(creado.id)).toMatchObject({ clubId: clubUg.id, universidadAnfitriona: 'UG' });
  });
});

describe('Mis reservas', () => {
  interface MiReserva {
    eventoId: string;
    enlaceAcceso?: string;
    asistencia: string | null;
    [clave: string]: unknown;
  }

  async function misReservas(token: string, init: RequestInit = {}) {
    const res = await app.request('/yo/reservas', conToken(token, init));
    return { estado: res.status, cuerpo: (await res.json()) as { reservas: MiReserva[]; codigo?: string } };
  }

  it('R10.2 R10.1 devuelve solo las reservas de la Sesion, ordenadas por inicio y con los datos de acceso', async () => {
    const tarde = evento({ inicio: new Date('2026-12-26T15:00:00.000Z'), fin: new Date('2026-12-26T17:00:00.000Z') });
    const temprano = evento({
      inicio: new Date('2026-12-22T15:00:00.000Z'),
      fin: new Date('2026-12-22T17:00:00.000Z'),
      clubId: clubUg.id,
      universidadAnfitriona: 'UG',
    });
    const ajeno = evento();
    await Promise.all([tarde, temprano, ajeno].map((e) => repo.crearEvento(e)));
    const [tokUg, tokUcsg, tokEspol] = await Promise.all([login(personas.estUg), login(personas.estUcsg), login(personas.estEspol)]);
    for (const [token, id] of [
      [tokUg, tarde.id],
      [tokUg, temprano.id],
      [tokUcsg, tarde.id],
      [tokUcsg, ajeno.id],
      [tokEspol, temprano.id],
    ] as const) {
      expect((await reservarComo(token, id)).estado).toBe(201);
    }

    // El `sub` de otro estudiante en la consulta o las cabeceras no cambia de quién son las reservas (R1.6).
    const otro = personas.estUcsg.cuenta.sub;
    const res = await app.request(`/yo/reservas?sub=${otro}`, { headers: { authorization: `Bearer ${tokUg}`, 'x-sub': otro } });
    expect(res.status).toBe(200);
    const { reservas } = (await res.json()) as { reservas: MiReserva[] };
    expect(reservas.map((r) => r.eventoId)).toEqual([temprano.id, tarde.id]);
    expect(reservas[0]).toEqual({
      eventoId: temprano.id,
      titulo: temprano.titulo,
      inicio: '2026-12-22T15:00:00.000Z',
      fin: '2026-12-22T17:00:00.000Z',
      modalidad: 'PRESENCIAL',
      universidadAnfitriona: 'UG',
      club: { id: clubUg.id, nombre: clubUg.nombre, tipo: 'RAMA' },
      sede: { campus: 'Campus Prueba', lugar: 'Aula 101' },
      instrucciones: temprano.instrucciones,
      tipo: 'INTERNA',
      creadaEn: INICIO.toISOString(),
      asistencia: null,
      esDemo: true,
    });
    expect(reservas[1]).toMatchObject({ tipo: 'EXTERNA', club: { id: clubEspol.id } });

    expect((await misReservas(tokUcsg)).cuerpo.reservas.map((r) => r.eventoId).sort()).toEqual([tarde.id, ajeno.id].sort());
    expect((await misReservas(tokEspol)).cuerpo.reservas.map((r) => r.eventoId)).toEqual([temprano.id]);
  });

  it('R10.1 el Enlace_Acceso solo va en reservas virtuales o híbridas, y la Asistencia muestra su fecha', async () => {
    const ENLACE = 'https://reunion.demo.test/sala';
    const virtual = evento({ modalidad: 'VIRTUAL', sede: undefined, enlaceAcceso: ENLACE });
    const hibrido = evento({ modalidad: 'HIBRIDA', enlaceAcceso: `${ENLACE}-hibrida`, inicio: new Date('2026-12-24T15:00:00.000Z'), fin: new Date('2026-12-24T17:00:00.000Z') });
    // Un enlace guardado en un evento presencial no se entrega.
    const presencial = evento({ enlaceAcceso: `${ENLACE}-presencial`, inicio: new Date('2026-12-25T15:00:00.000Z'), fin: new Date('2026-12-25T17:00:00.000Z') });
    await Promise.all([virtual, hibrido, presencial].map((e) => repo.crearEvento(e)));
    const token = await login(personas.estUg);
    for (const e of [virtual, hibrido, presencial]) expect((await reservarComo(token, e.id)).estado).toBe(201);
    const marca = new Date('2026-12-24T16:00:00.000Z');
    repo.reservas.get(claveReservaMemoria(hibrido.id, personas.estUg.cuenta.sub))!.asistenciaEn = marca;

    const { estado, cuerpo } = await misReservas(token);
    expect(estado).toBe(200);
    const [rv, rh, rp] = cuerpo.reservas;
    expect(rv).toMatchObject({ eventoId: virtual.id, enlaceAcceso: ENLACE, asistencia: null });
    expect(rv).not.toHaveProperty('sede');
    expect(rh).toMatchObject({ eventoId: hibrido.id, enlaceAcceso: `${ENLACE}-hibrida`, asistencia: marca.toISOString() });
    expect(rp).toMatchObject({ eventoId: presencial.id, asistencia: null });
    expect(rp).not.toHaveProperty('enlaceAcceso');
  });

  it('R10.2 omite la reserva cuyo evento ya no existe sin fallar', async () => {
    const queda = evento();
    const borrado = evento();
    await Promise.all([queda, borrado].map((e) => repo.crearEvento(e)));
    const token = await login(personas.estUg);
    expect((await reservarComo(token, queda.id)).estado).toBe(201);
    expect((await reservarComo(token, borrado.id)).estado).toBe(201);
    repo.eventos.delete(borrado.id);

    const { estado, cuerpo } = await misReservas(token);
    expect(estado).toBe(200);
    expect(cuerpo.reservas.map((r) => r.eventoId)).toEqual([queda.id]);
  });

  it('R10.2 un estudiante sin reservas recibe una lista vacía', async () => {
    const { estado, cuerpo } = await misReservas(await login(personas.estUcsg));
    expect(estado).toBe(200);
    expect(cuerpo).toEqual({ reservas: [] });
  });

  it('R10.2 un organizador recibe 403 PROHIBIDO aunque se declare estudiante', async () => {
    const res = await app.request('/yo/reservas?rol=ESTUDIANTE', {
      headers: { authorization: `Bearer ${await login(personas.orgEspol)}`, 'x-rol': 'ESTUDIANTE' },
    });
    expect(res.status).toBe(403);
    const cuerpo = (await res.json()) as Record<string, unknown>;
    expect(cuerpo.codigo).toBe('PROHIBIDO');
    expect(Object.keys(cuerpo).sort()).toEqual(['codigo', 'idSolicitud', 'mensaje']);
  });
});

describe('Rutas del organizador', () => {
  interface Conteos {
    ofrecidos: number;
    reservasExternas: number;
    asistenciasExternas: number;
    porUniversidad: Record<'ESPOL' | 'UG' | 'UCSG', { reservas: number; asistencias: number }>;
    internas: { reservas: number; asistencias: number };
  }
  interface EventoClub {
    id: string;
    conteos: Conteos;
    [clave: string]: unknown;
  }
  interface ReservaClub {
    reservaId: string;
    estudiante: Record<string, unknown> | null;
    tipo: string;
    creadaEn: string;
    asistencia: string | null;
  }

  const MINUTO = 60_000;
  const put = (token: string): RequestInit => conToken(token, { method: 'PUT' });
  const rutaAsistencia = (eventoId: string, reservaId: string) => `/club/eventos/${eventoId}/reservas/${reservaId}/asistencia`;

  async function misEventos(token: string, ruta = '/club/eventos', init: RequestInit = {}) {
    const res = await app.request(ruta, conToken(token, init));
    expect(res.status).toBe(200);
    return (await res.json()) as { proximos: EventoClub[]; pasados: EventoClub[]; resumen: Conteos };
  }

  async function reservasDe(token: string, eventoId: string) {
    const res = await app.request(`/club/eventos/${eventoId}/reservas`, conToken(token));
    return { estado: res.status, texto: await res.text() };
  }

  async function marcar(token: string, eventoId: string, reservaId: string) {
    const res = await app.request(rutaAsistencia(eventoId, reservaId), put(token));
    return { estado: res.status, cuerpo: (await res.json()) as Record<string, unknown> };
  }

  /** Reserva guardada directamente (p. ej. en un evento ya terminado, que la API no admite). */
  function reservaDirecta(e: Evento, p: Persona, asistenciaEn?: Date): void {
    repo.reservas.set(claveReservaMemoria(e.id, p.cuenta.sub), {
      eventoId: e.id,
      sub: p.cuenta.sub,
      universidadEstudiante: p.cuenta.universidad,
      universidadAnfitriona: e.universidadAnfitriona,
      tipo: p.cuenta.universidad === e.universidadAnfitriona ? 'INTERNA' : 'EXTERNA',
      creadaEn: new Date(INICIO.getTime() - 10 * 24 * 3_600_000),
      ...(asistenciaEn ? { asistenciaEn } : {}),
      esDemo: true,
    });
  }

  const proximoA = () => evento({ titulo: 'Próximo A', inicio: new Date('2026-12-23T15:00:00.000Z'), fin: new Date('2026-12-23T17:00:00.000Z'), cupoExterno: 2 });
  const proximoB = () => evento({ titulo: 'Próximo B', inicio: new Date('2026-12-24T15:00:00.000Z'), fin: new Date('2026-12-24T17:00:00.000Z'), cupoExterno: 1 });
  const pasado = () => evento({ titulo: 'Pasado', inicio: new Date('2026-12-10T15:00:00.000Z'), fin: new Date('2026-12-10T17:00:00.000Z'), cupoExterno: 3 });

  it('R11.1 lista solo los eventos del club de la sesión, incluidos los terminados, en próximos y pasados', async () => {
    const [a, b, p] = [proximoA(), proximoB(), pasado()];
    const enCurso = evento({ inicio: new Date(INICIO.getTime() - 30 * MINUTO), fin: new Date(INICIO.getTime() + 30 * MINUTO) });
    const justoTermina = evento({ inicio: new Date(INICIO.getTime() - 60 * MINUTO), fin: new Date(INICIO) });
    const ajeno = evento({ clubId: clubUg.id, universidadAnfitriona: 'UG' });
    for (const e of [b, ajeno, p, a, enCurso, justoTermina]) await repo.crearEvento(e);
    const token = await login(personas.orgEspol);

    const lista = await misEventos(token);
    expect(lista.proximos.map((e) => e.id)).toEqual([enCurso.id, a.id, b.id]);
    expect(lista.pasados.map((e) => e.id)).toEqual([justoTermina.id, p.id]);
    expect(lista.proximos[1]).toEqual({
      id: a.id,
      titulo: 'Próximo A',
      inicio: '2026-12-23T15:00:00.000Z',
      fin: '2026-12-23T17:00:00.000Z',
      modalidad: 'PRESENCIAL',
      politica: 'PUBLICO_GENERAL',
      universidadAnfitriona: 'ESPOL',
      aforo: 4,
      cupoExterno: 2,
      cupoInterno: 2,
      disponibles: { internos: 2, externos: 2 },
      esDemo: true,
      conteos: {
        ofrecidos: 2,
        reservasExternas: 0,
        asistenciasExternas: 0,
        porUniversidad: { ESPOL: { reservas: 0, asistencias: 0 }, UG: { reservas: 0, asistencias: 0 }, UCSG: { reservas: 0, asistencias: 0 } },
        internas: { reservas: 0, asistencias: 0 },
      },
    });

    // R1.6: el club enviado en la consulta o las cabeceras no cambia la lista.
    const inyectada = await misEventos(token, `/club/eventos?clubId=${clubUg.id}`, { headers: { 'x-club-id': clubUg.id } });
    expect(inyectada).toEqual(lista);
    // El organizador de UG solo ve su evento.
    const ug = await misEventos(await login(personas.orgUg));
    expect([...ug.proximos, ...ug.pasados].map((e) => e.id)).toEqual([ajeno.id]);
  });

  it('R12.8 el resumen del club es la suma campo a campo de los conteos de todos sus eventos', async () => {
    const [a, b, p] = [proximoA(), proximoB(), pasado()];
    const ajeno = evento({ clubId: clubUg.id, universidadAnfitriona: 'UG', cupoExterno: 2 });
    for (const e of [a, b, p, ajeno]) await repo.crearEvento(e);
    const [tokUg, tokUcsg, tokEspol] = await Promise.all([login(personas.estUg), login(personas.estUcsg), login(personas.estEspol)]);
    for (const [token, id] of [
      [tokUg, a.id],
      [tokEspol, a.id],
      [tokUcsg, b.id],
      [tokEspol, ajeno.id],
    ] as const) {
      expect((await reservarComo(token, id)).estado).toBe(201);
    }
    reservaDirecta(p, personas.estUcsg, new Date('2026-12-10T16:00:00.000Z'));
    reservaDirecta(p, personas.estEspol, new Date('2026-12-10T16:00:00.000Z'));
    const token = await login(personas.orgEspol);
    expect((await marcar(token, a.id, personas.estUg.cuenta.sub)).estado).toBe(200);

    const { proximos, pasados, resumen } = await misEventos(token);
    const todos = [...proximos, ...pasados];
    expect(todos.map((e) => e.id).sort()).toEqual([a.id, b.id, p.id].sort());
    const suma = (f: (c: Conteos) => number) => todos.reduce((t, e) => t + f(e.conteos), 0);
    expect(resumen).toEqual({
      ofrecidos: suma((c) => c.ofrecidos),
      reservasExternas: suma((c) => c.reservasExternas),
      asistenciasExternas: suma((c) => c.asistenciasExternas),
      porUniversidad: Object.fromEntries(
        (['ESPOL', 'UG', 'UCSG'] as const).map((u) => [
          u,
          { reservas: suma((c) => c.porUniversidad[u].reservas), asistencias: suma((c) => c.porUniversidad[u].asistencias) },
        ]),
      ),
      internas: { reservas: suma((c) => c.internas.reservas), asistencias: suma((c) => c.internas.asistencias) },
    });
    // Valores literales: 2 + 1 + 3 ofrecidos; la reserva interna en el evento de UG no cuenta.
    expect(resumen).toEqual({
      ofrecidos: 6,
      reservasExternas: 3,
      asistenciasExternas: 2,
      porUniversidad: { ESPOL: { reservas: 0, asistencias: 0 }, UG: { reservas: 1, asistencias: 1 }, UCSG: { reservas: 2, asistencias: 1 } },
      internas: { reservas: 2, asistencias: 1 },
    });
  });

  it('R11.4 un estudiante recibe 403 PROHIBIDO en las tres rutas, aunque se declare organizador, sin cambios', async () => {
    const e = proximoA();
    await repo.crearEvento(e);
    expect((await reservarComo(await login(personas.estUg), e.id)).estado).toBe(201);
    const token = await login(personas.estEspol);
    const cabeceras = { 'x-rol': 'ORGANIZADOR', 'x-club-id': clubEspol.id };
    const intentos: [string, RequestInit][] = [
      ['/club/eventos?rol=ORGANIZADOR', { headers: cabeceras }],
      [`/club/eventos/${e.id}/reservas?rol=ORGANIZADOR`, { headers: cabeceras }],
      [`${rutaAsistencia(e.id, personas.estUg.cuenta.sub)}?rol=ORGANIZADOR`, { method: 'PUT', headers: cabeceras }],
      // Un estudiante no puede marcar su propia asistencia.
      [rutaAsistencia(e.id, personas.estEspol.cuenta.sub), { method: 'PUT' }],
    ];
    for (const [ruta, init] of intentos) {
      const res = await app.request(ruta, conToken(token, init));
      expect(res.status, ruta).toBe(403);
      const cuerpo = (await res.json()) as Record<string, unknown>;
      expect(cuerpo.codigo, ruta).toBe('PROHIBIDO');
      expect(Object.keys(cuerpo).sort()).toEqual(['codigo', 'idSolicitud', 'mensaje']);
    }
    expect(repo.reservas.get(claveReservaMemoria(e.id, personas.estUg.cuenta.sub))).not.toHaveProperty('asistenciaEn');
  });

  it('R11.3 R18.7 un organizador de otro club recibe 403 en reservas y asistencia, sin datos ni cambios', async () => {
    const e = proximoA();
    await repo.crearEvento(e);
    expect((await reservarComo(await login(personas.estUg), e.id)).estado).toBe(201);
    const antes = structuredClone([...repo.reservas.entries()]);
    const token = await login(personas.orgUg);

    const lista = await reservasDe(token, e.id);
    expect(lista.estado).toBe(403);
    const cuerpo = JSON.parse(lista.texto) as Record<string, unknown>;
    expect(cuerpo.codigo).toBe('PROHIBIDO');
    expect(Object.keys(cuerpo).sort()).toEqual(['codigo', 'idSolicitud', 'mensaje']);
    expect(lista.texto).not.toContain(personas.estUg.cuenta.nombre);

    const marca = await marcar(token, e.id, personas.estUg.cuenta.sub);
    expect(marca.estado).toBe(403);
    expect(marca.cuerpo.codigo).toBe('PROHIBIDO');
    expect([...repo.reservas.entries()]).toEqual(antes);
  });

  it('R11.3 R11.8 un evento inexistente responde 404 NO_ENCONTRADO en reservas y asistencia', async () => {
    const token = await login(personas.orgEspol);
    const lista = await reservasDe(token, 'no-existe');
    expect(lista.estado).toBe(404);
    expect((JSON.parse(lista.texto) as { codigo: string }).codigo).toBe('NO_ENCONTRADO');
    expect((await marcar(token, 'no-existe', personas.estUg.cuenta.sub)).estado).toBe(404);
    expect(repo.reservas.size).toBe(0);
  });

  it('R3.9 R11.2 la lista de reservas trae solo nombre, apellido, universidad y carrera, sin correos, ordenada por creación', async () => {
    const e = proximoA();
    await repo.crearEvento(e);
    const orden = [personas.estUcsg, personas.estEspol, personas.estUg];
    for (const [i, p] of orden.entries()) {
      ahora = new Date(INICIO.getTime() + i * MINUTO);
      expect((await reservarComo(await login(p), e.id)).estado).toBe(201);
    }
    // Una reserva de otro evento no aparece.
    const otro = proximoB();
    await repo.crearEvento(otro);
    expect((await reservarComo(await login(personas.estUg), otro.id)).estado).toBe(201);

    const { estado, texto } = await reservasDe(await login(personas.orgEspol), e.id);
    expect(estado).toBe(200);
    const cuerpo = JSON.parse(texto) as { evento: Record<string, unknown>; conteos: Conteos; reservas: ReservaClub[] };
    expect(cuerpo.evento).toMatchObject({ id: e.id, titulo: e.titulo, cupoExterno: 2, cupoInterno: 2, disponibles: { internos: 1, externos: 0 } });
    expect(cuerpo.reservas.map((r) => r.reservaId)).toEqual(orden.map((p) => p.cuenta.sub));
    expect(cuerpo.reservas[0]).toEqual({
      reservaId: personas.estUcsg.cuenta.sub,
      estudiante: { nombre: 'Casimira', apellido: 'Visitante', universidad: 'UCSG', carrera: 'Ingeniería de Prueba' },
      tipo: 'EXTERNA',
      creadaEn: INICIO.toISOString(),
      asistencia: null,
    });
    for (const r of cuerpo.reservas) expect(Object.keys(r.estudiante ?? {}).sort()).toEqual(['apellido', 'carrera', 'nombre', 'universidad']);
    expect(cuerpo.reservas.map((r) => r.tipo)).toEqual(['EXTERNA', 'INTERNA', 'EXTERNA']);
    for (const p of orden) expect(texto).not.toContain(p.cuenta.correo);
    expect(texto).not.toContain('@');
    expect(cuerpo.conteos).toMatchObject({ ofrecidos: 2, reservasExternas: 2, asistenciasExternas: 0, internas: { reservas: 1, asistencias: 0 } });
  });

  it('R11.5 la marca registra la Asistencia con la fecha y hora del reloj y actualiza los conteos', async () => {
    const e = proximoA();
    await repo.crearEvento(e);
    expect((await reservarComo(await login(personas.estUg), e.id)).estado).toBe(201);
    const token = await login(personas.orgEspol);
    ahora = new Date(INICIO.getTime() + 7 * MINUTO);

    const marca = await marcar(token, e.id, personas.estUg.cuenta.sub);
    expect(marca).toEqual({ estado: 200, cuerpo: { cambiado: true, asistencia: ahora.toISOString() } });
    expect(repo.reservas.get(claveReservaMemoria(e.id, personas.estUg.cuenta.sub))?.asistenciaEn).toEqual(ahora);

    const { texto } = await reservasDe(token, e.id);
    const cuerpo = JSON.parse(texto) as { conteos: Conteos; reservas: ReservaClub[] };
    expect(cuerpo.reservas[0]?.asistencia).toBe(ahora.toISOString());
    expect(cuerpo.conteos).toMatchObject({ reservasExternas: 1, asistenciasExternas: 1, porUniversidad: { UG: { reservas: 1, asistencias: 1 } } });
  });

  it('R11.6 R18.5 una segunda marca responde 200 cambiado: false con la misma fecha y los mismos conteos', async () => {
    const e = proximoA();
    await repo.crearEvento(e);
    expect((await reservarComo(await login(personas.estUg), e.id)).estado).toBe(201);
    const token = await login(personas.orgEspol);
    const primera = await marcar(token, e.id, personas.estUg.cuenta.sub);
    expect(primera.cuerpo).toEqual({ cambiado: true, asistencia: INICIO.toISOString() });
    const antes = await reservasDe(token, e.id);
    const eventosAntes = await misEventos(token);

    ahora = new Date(INICIO.getTime() + 5 * MINUTO);
    const segunda = await marcar(token, e.id, personas.estUg.cuenta.sub);
    expect(segunda).toEqual({ estado: 200, cuerpo: { cambiado: false, asistencia: INICIO.toISOString() } });
    expect(repo.reservas.get(claveReservaMemoria(e.id, personas.estUg.cuenta.sub))?.asistenciaEn).toEqual(INICIO);
    expect(await reservasDe(token, e.id)).toEqual(antes);
    expect(await misEventos(token)).toEqual(eventosAntes);
  });

  it('R11.8 una reserva de otro evento o inexistente responde 404 NO_ENCONTRADO sin crear ni modificar datos', async () => {
    const a = proximoA();
    const b = proximoB();
    await repo.crearEvento(a);
    await repo.crearEvento(b);
    expect((await reservarComo(await login(personas.estUg), b.id)).estado).toBe(201);
    const antes = structuredClone([...repo.reservas.entries()]);
    const token = await login(personas.orgEspol);

    for (const reservaId of [personas.estUg.cuenta.sub, 'no-existe']) {
      const r = await marcar(token, a.id, reservaId);
      expect(r.estado, reservaId).toBe(404);
      expect(r.cuerpo.codigo).toBe('NO_ENCONTRADO');
    }
    expect([...repo.reservas.entries()]).toEqual(antes);
    expect(repo.reservas.has(claveReservaMemoria(a.id, personas.estUg.cuenta.sub))).toBe(false);
  });

  // Revisión 5.4: los contadores del evento pueden ir atrasados respecto a las Reservas leídas
  // (GSI2 o una Reserva confirmada entre las dos lecturas). `reservaDirecta` guarda la Reserva sin
  // tocar los contadores, que quedan en 0: los cupos libres deben salir de las mismas Reservas.
  it.each([
    { bolsa: 'externa', persona: 'estUg', esperado: { internos: 1, externos: 0 }, externas: 1, internas: 0 },
    { bolsa: 'interna', persona: 'estEspol', esperado: { internos: 0, externos: 1 }, externas: 0, internas: 1 },
  ] as const)(
    'R12.4 R12.5 R12.8 con el contador en 0 y una reserva $bolsa ya leída, listado y detalle no muestran ese cupo como libre',
    async ({ persona, esperado, externas, internas }) => {
      const e = evento({ aforo: 2, cupoExterno: 1 });
      await repo.crearEvento(e);
      reservaDirecta(e, personas[persona]);
      expect(repo.eventos.get(e.id)).toMatchObject({ reservasInternas: 0, reservasExternas: 0 });
      const token = await login(personas.orgEspol);
      const conteosEsperados = { ofrecidos: 1, reservasExternas: externas, internas: { reservas: internas, asistencias: 0 } };

      const lista = await misEventos(token);
      const enLista = lista.proximos.find((x) => x.id === e.id);
      expect(enLista).toMatchObject({ cupoExterno: 1, cupoInterno: 1, disponibles: esperado, conteos: conteosEsperados });
      expect(lista.resumen).toMatchObject(conteosEsperados);

      const { estado, texto } = await reservasDe(token, e.id);
      expect(estado).toBe(200);
      const detalle = JSON.parse(texto) as { evento: Record<string, unknown>; conteos: Conteos };
      expect(detalle.evento).toMatchObject({ cupoExterno: 1, cupoInterno: 1, disponibles: esperado });
      expect(detalle.conteos).toMatchObject(conteosEsperados);
    },
  );
});
