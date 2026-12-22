// Pruebas de ejemplo de reglas y autorización contra la API (`app.request()` + RepositorioMemoria),
// tarea 7.1 (Req. 8.10, 8.11, 18.2, 18.4, 18.7). Este archivo solo cubre los huecos de la matriz;
// lo demás ya lo prueban los archivos citados, que no se duplican aquí.
//
// Matriz de cobertura a nivel de API (líneas aproximadas en packages/api/test/app.test.ts). Las
// filas de motivos usan `esperarRechazo` (≈l. 592), que verifica estado HTTP, `codigo`, que no se
// crea la Reserva y que los contadores del evento no cambian.
//
// | Caso                                          | Estado | Prueba existente                                     |
// |-----------------------------------------------|--------|------------------------------------------------------|
// | NO_ES_ESTUDIANTE                              | 403    | l. 612 'R8.2 R7.6 …' (y l. 537 'R8.2 rechaza …')     |
// | EVENTO_INICIADO                               | 409    | l. 624 'R8.3 R7.6 …'                                 |
// | SOLO_UNIVERSIDAD_ANFITRIONA                   | 403    | l. 630 'R8.4 R7.6 …' (y l. 919 'R1.6 R1.5 …')        |
// | UNIVERSIDAD_NO_INVITADA                       | 403    | l. 637 'R8.5 R8.10 R1.6 …'                           |
// | YA_RESERVADO                                  | 409    | l. 651 'R8.6 R7.6 …' (y l. 526 'R8.6 …')             |
// | CUPOS_INTERNOS_AGOTADOS                       | 409    | l. 667 'R8.7 R7.6 …'                                 |
// | CUPOS_EXTERNOS_AGOTADOS                       | 409    | l. 676 'R8.8 R7.6 …' (y l. 751 'R9.1 R8.8 …')        |
// | Evento inexistente                            | 404    | l. 546 'R8.11 …' y l. 685 'R8.11 …'                  |
// | R18.4 interno con Cupo_Interno lleno y        | 409    | l. 667: CUPOS_INTERNOS_AGOTADOS, reservasExternas 0  |
// |   Cupo_Externo libre                          |        |                                                      |
// | R18.4 interno con Cupo_Interno libre: su      | 201    | HUECO: solo implícito en l. 488 'R8.1 …' (1 y 1) y   |
// |   reserva solo sube el contador interno       |        | en bolsas.propiedades.test.ts l. 225 (propiedad).    |
// |                                               |        | Se cubre abajo con un ejemplo explícito.             |
// | R18.7 organizador de otro club: listar        | 403    | l. 1282 'R11.3 R18.7 …' (sin datos ni cambios)       |
// |   reservas y marcar asistencia                |        |                                                      |
//
// Estados HTTP por motivo en el Modulo_Reglas: packages/core/src/elegibilidad.test.ts l. 148
// ('R8.10 …'); evaluación de cada motivo en core: l. 43–101 del mismo archivo.
// La parte de R18.7 sobre editar el perfil de un Club ajeno no tiene ruta todavía (perfil del club,
// fase posterior) y queda fuera de esta tarea.
//
// Las contraseñas se generan en cada ejecución; no se usa el `.env`.
import { randomBytes, randomUUID } from 'node:crypto';
import { beforeEach, describe, expect, it } from 'vitest';
import type { Evento, RegistroCuenta, Universidad } from '@pasate/core';
import { createApp } from '../src/app';
import { hashearContrasena } from '../src/identidad/hashLocal';
import { crearIdentidadLocal } from '../src/identidad/local';
import { crearLoggerJson } from '../src/log';
import { RepositorioMemoria } from '../src/repositorio/memoria';

const ENV_LOCAL = { PASATE_ENTORNO: 'local', PASATE_IDENTIDAD: 'local' };
const AHORA = new Date('2026-12-21T15:00:00.000Z');
const CLUB_ID = 'club-espol-reglas';

let repo: RepositorioMemoria;
let app: ReturnType<typeof createApp>;

beforeEach(() => {
  repo = new RepositorioMemoria();
  repo.clubes.set(CLUB_ID, {
    id: CLUB_ID,
    nombre: 'Club de Reglas ESPOL',
    tipo: 'CLUB',
    universidad: 'ESPOL',
    descripcion: 'Club ficticio de pruebas.',
    enlaces: [],
    esDemo: true,
  });
  const identidad = crearIdentidadLocal({ credenciales: repo, reloj: () => AHORA, env: ENV_LOCAL });
  app = createApp({
    repo,
    identidad: identidad.resolver,
    rutasIdentidadLocal: identidad.rutas,
    reloj: () => AHORA,
    log: crearLoggerJson(() => {}),
    origenWeb: 'http://localhost:5173',
    esperarReintento: async () => {},
  });
});

const post = (cuerpo: unknown, token?: string): RequestInit => ({
  method: 'POST',
  headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
  body: JSON.stringify(cuerpo),
});

/** Registra un estudiante demo con Registro_Cuenta y devuelve su token de la Identidad_Local. */
async function estudiante(universidad: Universidad, alias: string): Promise<{ sub: string; token: string }> {
  const clave = `pr${randomBytes(9).toString('hex')}9`;
  const cuenta: RegistroCuenta = {
    sub: randomUUID(),
    correo: `${alias}@${universidad.toLowerCase()}.demo.test`,
    nombre: 'Estudiante',
    apellido: 'Prueba',
    universidad,
    rol: 'ESTUDIANTE',
    carrera: 'Ingeniería de Prueba',
    intereses: [],
    esDemo: true,
    creadoPorRegistro: false,
  };
  const { hash, sal } = await hashearContrasena(clave);
  repo.credenciales.set(cuenta.correo, { sub: cuenta.sub, hash, sal });
  repo.cuentas.set(cuenta.sub, cuenta);
  const res = await app.request('/local/auth/login', post({ correo: cuenta.correo, contrasena: clave }));
  expect(res.status).toBe(200);
  return { sub: cuenta.sub, token: ((await res.json()) as { token: string }).token };
}

async function reservar(token: string, eventoId: string) {
  const res = await app.request(`/eventos/${eventoId}/reservas`, post({}, token));
  return { estado: res.status, cuerpo: (await res.json()) as Record<string, unknown> };
}

async function elegibilidad(token: string, eventoId: string) {
  const res = await app.request(`/eventos/${eventoId}`, { headers: { authorization: `Bearer ${token}` } });
  expect(res.status).toBe(200);
  return ((await res.json()) as { evento: { elegibilidad: Record<string, unknown> } }).evento.elegibilidad;
}

describe('Reglas de bolsas a nivel de API', () => {
  it('R18.4 R8.13 un estudiante interno solo consume el Cupo_Interno; el Cupo_Externo queda intacto para los externos', async () => {
    // Aforo 3 con 1 Cupo_Externo: Cupo_Interno = 2.
    const e: Evento = {
      id: randomUUID(),
      titulo: 'Taller de bolsas',
      descripcion: 'Taller ficticio para pruebas de bolsas.',
      facilitador: { nombre: 'Facilitadora Prueba', resena: '' },
      inicio: new Date('2026-12-23T15:00:00.000Z'),
      fin: new Date('2026-12-23T17:00:00.000Z'),
      modalidad: 'PRESENCIAL',
      sede: { campus: 'Campus Prueba', lugar: 'Aula 101' },
      instrucciones: 'Entrar por la puerta principal con la reserva.',
      aforo: 3,
      politica: 'PUBLICO_GENERAL',
      invitadas: [],
      cupoExterno: 1,
      clubId: CLUB_ID,
      universidadAnfitriona: 'ESPOL',
      esDemo: true,
    };
    await repo.crearEvento(e);
    const internos = await Promise.all(['int.uno', 'int.dos', 'int.tres'].map((a) => estudiante('ESPOL', a)));
    const externo = await estudiante('UG', 'ext.uno');

    // Con ambas bolsas libres, cada reserva interna sube solo el contador interno.
    for (const [i, interno] of internos.slice(0, 2).entries()) {
      const r = await reservar(interno.token, e.id);
      expect(r.estado).toBe(201);
      expect((r.cuerpo.reserva as { tipo: string }).tipo).toBe('INTERNA');
      expect(repo.eventos.get(e.id)).toMatchObject({ reservasInternas: i + 1, reservasExternas: 0 });
      expect(await elegibilidad(externo.token, e.id)).toEqual({ estado: 'PUEDE_RESERVAR', tipo: 'EXTERNA', disponibles: 1 });
    }

    // Con el Cupo_Interno lleno, el tercer interno no toma el cupo externo libre.
    const rechazo = await reservar(internos[2]!.token, e.id);
    expect(rechazo.estado).toBe(409);
    expect(rechazo.cuerpo.codigo).toBe('CUPOS_INTERNOS_AGOTADOS');
    expect(repo.eventos.get(e.id)).toMatchObject({ reservasInternas: 2, reservasExternas: 0 });
    expect(repo.reservas.size).toBe(2);

    // El cupo externo sigue disponible para el externo.
    const r = await reservar(externo.token, e.id);
    expect(r.estado).toBe(201);
    expect((r.cuerpo.reserva as { tipo: string }).tipo).toBe('EXTERNA');
    expect(repo.eventos.get(e.id)).toMatchObject({ reservasInternas: 2, reservasExternas: 1 });
  });
});
