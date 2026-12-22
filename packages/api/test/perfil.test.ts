// Mi perfil (`GET /yo` y `PUT /yo/perfil`, tarea 11.2) con el repositorio en memoria. La escritura
// en DynamoDB Local está en `registro.integracion.test.ts`.
import { describe, expect, it } from 'vitest';
import type { Club, Evento, RegistroCuenta, Reserva } from '@pasate/core';
import { createApp } from '../src/app';
import { tokenBearer } from '../src/http';
import { claveReservaMemoria, RepositorioMemoria } from '../src/repositorio/memoria';

const AHORA = new Date('2026-12-21T15:00:00.000Z');
const ORIGEN = 'http://localhost:5173';

const club: Club = {
  id: 'club-espol-prueba',
  nombre: 'Club de Prueba ESPOL',
  tipo: 'CLUB',
  universidad: 'ESPOL',
  descripcion: 'Club ficticio de pruebas.',
  enlaces: [],
  esDemo: true,
};

const estudiante: RegistroCuenta = {
  sub: 'sub-est-ug',
  correo: 'est@ug.demo.test',
  nombre: 'Lucía',
  apellido: 'Prueba',
  universidad: 'UG',
  rol: 'ESTUDIANTE',
  carrera: 'Ingeniería en Datos',
  semestre: 3,
  intereses: [],
  esDemo: true,
  creadoPorRegistro: false,
};

const otroEstudiante: RegistroCuenta = {
  ...estudiante,
  sub: 'sub-est-ucsg',
  correo: 'otro@ucsg.demo.test',
  nombre: 'Pedro',
  universidad: 'UCSG',
  intereses: ['música'],
  presentacion: 'Presentación ajena.',
};

const organizador: RegistroCuenta = {
  sub: 'sub-org-espol',
  correo: 'org@espol.demo.test',
  nombre: 'Mateo',
  apellido: 'Prueba',
  universidad: 'ESPOL',
  rol: 'ORGANIZADOR',
  clubId: club.id,
  intereses: [],
  esDemo: true,
  creadoPorRegistro: false,
};

const TOKENS: Record<string, string> = {
  'token-est': estudiante.sub,
  'token-otro': otroEstudiante.sub,
  'token-org': organizador.sub,
};

function preparar() {
  const repo = new RepositorioMemoria();
  for (const c of [estudiante, otroEstudiante, organizador]) repo.cuentas.set(c.sub, structuredClone(c));
  repo.clubes.set(club.id, structuredClone(club));
  const app = createApp({
    repo,
    identidad: async (c) => TOKENS[tokenBearer(c) ?? ''] ?? null,
    reloj: () => AHORA,
    log: () => {},
    origenWeb: ORIGEN,
  });
  const put = (token: string, cuerpo: unknown) =>
    app.request('/yo/perfil', {
      method: 'PUT',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
      body: JSON.stringify(cuerpo),
    });
  const get = (token: string, ruta = '/yo') => app.request(ruta, { headers: { authorization: `Bearer ${token}` } });
  return { repo, app, put, get };
}

type CuerpoError = { codigo: string; campos?: { campo: string; mensaje: string }[] };

describe('GET /yo', () => {
  it('R3.2 el estudiante recibe nombre, apellido, correo, universidad, rol y su perfil, sin club', async () => {
    const { get } = preparar();
    const cuerpo = (await (await get('token-est')).json()) as Record<string, unknown>;
    expect(cuerpo).toMatchObject({
      nombre: 'Lucía',
      apellido: 'Prueba',
      correo: 'est@ug.demo.test',
      universidad: 'UG',
      rol: 'ESTUDIANTE',
      perfil: { carrera: 'Ingeniería en Datos', semestre: 3, intereses: [] },
    });
    expect(cuerpo).not.toHaveProperty('club');
  });

  it('R3.3 el organizador recibe su club con nombre; `null` si el club ya no existe', async () => {
    const { repo, get } = preparar();
    expect(await (await get('token-org')).json()).toMatchObject({
      rol: 'ORGANIZADOR',
      clubId: club.id,
      club: { id: club.id, nombre: club.nombre, tipo: 'CLUB' },
    });
    repo.clubes.clear();
    expect(await (await get('token-org')).json()).toMatchObject({ club: null });
  });
});

describe('PUT /yo/perfil', () => {
  it('R3.5 el estudiante guarda nombre, apellido, carrera, semestre, intereses y presentación en su Registro_Cuenta', async () => {
    const { repo, put, get } = preparar();
    const cambios = {
      nombre: ' Lucía Ana ',
      apellido: 'Ficticia',
      carrera: 'Arquitectura',
      semestre: 7,
      intereses: ['robótica', ' nube '],
      presentacion: 'Me gusta construir robots.',
    };
    const res = await put('token-est', cambios);
    expect(res.status).toBe(200);
    const esperado = {
      nombre: 'Lucía Ana',
      apellido: 'Ficticia',
      perfil: { carrera: 'Arquitectura', semestre: 7, intereses: ['robótica', 'nube'], presentacion: 'Me gusta construir robots.' },
    };
    expect(await res.json()).toMatchObject(esperado);
    expect(await (await get('token-est')).json()).toMatchObject(esperado);
    expect(repo.cuentas.get(estudiante.sub)).toMatchObject({ nombre: 'Lucía Ana', intereses: ['robótica', 'nube'], presentacion: 'Me gusta construir robots.' });
  });

  it('R3.5 solo cambian los campos enviados; una lista vacía y una presentación vacía los borran', async () => {
    const { repo, put } = preparar();
    expect((await put('token-est', { intereses: ['IA'], presentacion: 'Hola' })).status).toBe(200);
    expect((await put('token-est', { intereses: [], presentacion: '' })).status).toBe(200);
    expect(repo.cuentas.get(estudiante.sub)).toEqual({ ...estudiante, intereses: [], presentacion: '' });
  });

  it('R3.6 correo, universidad, rol, clubId y sub ajenos en el cuerpo no cambian nada de eso', async () => {
    const { repo, put } = preparar();
    const otroAntes = structuredClone(repo.cuentas.get(otroEstudiante.sub));
    const res = await put('token-est', {
      semestre: 4,
      correo: otroEstudiante.correo,
      universidad: 'ESPOL',
      rol: 'ORGANIZADOR',
      clubId: club.id,
      club: club.id,
      sub: otroEstudiante.sub,
    });
    expect(res.status).toBe(200);
    const cuerpo = (await res.json()) as Record<string, unknown>;
    expect(cuerpo).toMatchObject({ sub: estudiante.sub, correo: estudiante.correo, universidad: 'UG', rol: 'ESTUDIANTE' });
    expect(cuerpo).not.toHaveProperty('clubId');
    expect(repo.cuentas.get(estudiante.sub)).toEqual({ ...estudiante, semestre: 4 });
    expect(repo.cuentas.get(otroEstudiante.sub)).toEqual(otroAntes);
  });

  it('R3.7 intereses y presentación fuera de límite responden 400 VALIDACION con su campo, sin guardar', async () => {
    const { repo, put } = preparar();
    const antes = structuredClone([...repo.cuentas.entries()]);
    const casos: [unknown, string[]][] = [
      [{ intereses: ['a', 'b', 'c', 'd', 'e', 'f'] }, ['intereses']],
      [{ intereses: ['x'.repeat(31)] }, ['intereses']],
      [{ presentacion: 'p'.repeat(281) }, ['presentacion']],
      [{ nombre: '', apellido: 'a'.repeat(61), carrera: 'Arquitectura' }, ['nombre', 'apellido']],
    ];
    for (const [cuerpo, campos] of casos) {
      const res = await put('token-est', cuerpo);
      expect(res.status).toBe(400);
      const error = (await res.json()) as CuerpoError;
      expect(error.codigo).toBe('VALIDACION');
      expect(error.campos?.map((c) => c.campo)).toEqual(campos);
    }
    expect([...repo.cuentas.entries()]).toEqual(antes);
  });

  it('R3.8 cada Sesion lee y edita solo su propio perfil: la otra cuenta no ve los cambios', async () => {
    const { repo, put, get } = preparar();
    expect((await put('token-est', { presentacion: 'Solo mía.' })).status).toBe(200);
    const otro = (await (await get('token-otro')).json()) as { sub: string; perfil: { presentacion?: string } };
    expect(otro.sub).toBe(otroEstudiante.sub);
    expect(otro.perfil.presentacion).toBe('Presentación ajena.');
    expect(repo.cuentas.get(otroEstudiante.sub)).toEqual(otroEstudiante);
    // El endpoint no admite un identificador de cuenta: una ruta con id no existe.
    expect((await get('token-est', `/yo/perfil/${otroEstudiante.sub}`)).status).toBe(404);
    // Sin token válido no hay perfil que leer ni editar.
    expect((await put('token-desconocido', { nombre: 'Intruso' })).status).toBe(401);
    expect(repo.cuentas.get(estudiante.sub)?.nombre).toBe('Lucía');
  });

  it('R3.3 R3.6 el organizador cambia nombre y apellido; carrera, semestre, intereses y presentación se ignoran', async () => {
    const { repo, put } = preparar();
    const res = await put('token-org', {
      nombre: 'Mateo José',
      apellido: 'Ficticio',
      carrera: 'Arquitectura',
      semestre: 2,
      intereses: ['robótica'],
      presentacion: 'Hola',
      rol: 'ESTUDIANTE',
      clubId: 'otro-club',
    });
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ nombre: 'Mateo José', rol: 'ORGANIZADOR', clubId: club.id, club: { nombre: club.nombre } });
    expect(repo.cuentas.get(organizador.sub)).toEqual({ ...organizador, nombre: 'Mateo José', apellido: 'Ficticio' });
  });
});

describe('Reservas del evento tras editar el perfil', () => {
  it('R3.9 el Organizador_Anfitrion sigue recibiendo solo nombre, apellido, universidad y carrera', async () => {
    const { repo, put, get } = preparar();
    const evento: Evento = {
      id: 'evt-perfil',
      titulo: 'Taller de prueba',
      descripcion: 'Taller ficticio para pruebas de perfil.',
      facilitador: { nombre: 'Facilitadora Prueba', resena: '' },
      inicio: new Date('2026-12-23T15:00:00.000Z'),
      fin: new Date('2026-12-23T17:00:00.000Z'),
      modalidad: 'PRESENCIAL',
      sede: { campus: 'Campus Prueba', lugar: 'Aula 101' },
      instrucciones: 'Entrar por la puerta principal.',
      aforo: 4,
      politica: 'PUBLICO_GENERAL',
      invitadas: [],
      cupoExterno: 2,
      clubId: club.id,
      universidadAnfitriona: 'ESPOL',
      esDemo: true,
    };
    repo.eventos.set(evento.id, { ...evento, reservasInternas: 0, reservasExternas: 1 });
    const reserva: Reserva = {
      eventoId: evento.id,
      sub: estudiante.sub,
      universidadEstudiante: 'UG',
      universidadAnfitriona: 'ESPOL',
      tipo: 'EXTERNA',
      creadaEn: AHORA,
      esDemo: true,
    };
    repo.reservas.set(claveReservaMemoria(evento.id, estudiante.sub), reserva);

    expect((await put('token-est', { intereses: ['robótica'], presentacion: 'Texto privado.', nombre: 'Lucía Ana' })).status).toBe(200);
    const res = await get('token-org', `/club/eventos/${evento.id}/reservas`);
    expect(res.status).toBe(200);
    const { reservas } = (await res.json()) as { reservas: { estudiante: Record<string, unknown> }[] };
    expect(reservas.map((r) => r.estudiante)).toEqual([
      { nombre: 'Lucía Ana', apellido: 'Prueba', universidad: 'UG', carrera: 'Ingeniería en Datos' },
    ]);
  });
});
