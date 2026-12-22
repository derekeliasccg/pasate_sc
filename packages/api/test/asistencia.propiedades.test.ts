// Prueba de propiedad: marcar la Asistencia es idempotente (Req. 11.6). Cada caso prepara dos
// repositorios en memoria idénticos con un evento del club del organizador y de 1 a 10 Reservas
// (internas y externas, algunas con Asistencia previa). En A se marca una vez la Reserva objetivo;
// en B se marca k veces seguidas con el reloj avanzando entre marcas. La primera marca usa el
// mismo instante en A y B. Al final, el estado guardado y los conteos de ambas apps coinciden.
import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  clasificar,
  MODALIDADES,
  POLITICAS,
  UNIVERSIDADES,
  type Evento,
  type Modalidad,
  type RegistroCuenta,
  type Reserva,
  type Universidad,
} from '@pasate/core';
import { createApp } from '../src/app';
import { claveReservaMemoria, RepositorioMemoria } from '../src/repositorio/memoria';

const AHORA = new Date('2026-12-21T15:00:00.000Z');
const UN_MINUTO_MS = 60 * 1000;
const UNA_HORA_MS = 60 * UN_MINUTO_MS;
const UN_DIA_MS = 24 * UNA_HORA_MS;
const ID_EVENTO = 'evento-asistencia';
const CLUB_ANFITRION = 'club-anfitrion';
const SUB_ORGANIZADOR = 'org-anfitrion';

interface ReservaCaso {
  universidad: Universidad;
  /** Desfase de la Asistencia previa respecto de AHORA (siempre anterior), o `null` si no tiene. */
  asistenciaPreviaHace: number | null;
}

interface Caso {
  evento: Evento;
  reservas: ReservaCaso[];
  /** Índice de la Reserva objetivo dentro de `reservas`. */
  objetivo: number;
  /** Avance del reloj de B antes de cada marca posterior a la primera (k - 1 valores, k en 1..6). */
  avances: number[];
}

const subDe = (i: number) => `est-${i}`;

/** Sede y Enlace_Acceso coherentes con la Modalidad (Req. 6.9, 6.10). */
function lugarDe(modalidad: Modalidad): Pick<Evento, 'sede' | 'enlaceAcceso'> {
  return {
    ...(modalidad !== 'VIRTUAL' ? { sede: { campus: 'Campus Prueba', lugar: 'Aula 101' } } : {}),
    ...(modalidad !== 'PRESENCIAL' ? { enlaceAcceso: 'https://reunion.demo.test/sala' } : {}),
  };
}

const arbReserva: fc.Arbitrary<ReservaCaso> = fc.record({
  universidad: fc.constantFrom(...UNIVERSIDADES),
  asistenciaPreviaHace: fc.option(fc.integer({ min: 1, max: 3 * UN_DIA_MS }), { freq: 3 }),
});

const arbCaso: fc.Arbitrary<Caso> = fc
  .record({
    anfitriona: fc.constantFrom(...UNIVERSIDADES),
    politica: fc.constantFrom(...POLITICAS),
    modalidad: fc.constantFrom(...MODALIDADES),
    // Eventos futuros y ya iniciados o terminados: la Asistencia se marca en cualquier momento.
    inicioEn: fc.integer({ min: -7 * UN_DIA_MS, max: 7 * UN_DIA_MS }),
    reservas: fc.array(arbReserva, { minLength: 1, maxLength: 10 }),
    holguraInterna: fc.integer({ min: 0, max: 5 }),
    holguraExterna: fc.integer({ min: 0, max: 5 }),
    avances: fc.array(fc.integer({ min: UN_MINUTO_MS, max: UN_DIA_MS }), { minLength: 0, maxLength: 5 }),
  })
  .chain((base) =>
    fc.integer({ min: 0, max: base.reservas.length - 1 }).map((objetivo): Caso => {
      // Con Solo_Propia todas las Reservas son internas: no hay Estudiantes_Externos habilitados.
      const reservas =
        base.politica === 'SOLO_PROPIA' ? base.reservas.map((r) => ({ ...r, universidad: base.anfitriona })) : base.reservas;
      const externas = reservas.filter((r) => r.universidad !== base.anfitriona);
      const internas = reservas.length - externas.length;
      // Universidades_Invitadas: las de los estudiantes externos, o una distinta si no hay (Req. 6.14).
      const otras = UNIVERSIDADES.filter((u) => u !== base.anfitriona);
      const deExternas = otras.filter((u) => externas.some((r) => r.universidad === u));
      const invitadas = base.politica === 'INVITADAS' ? (deExternas.length > 0 ? deExternas : [otras[0]!]) : [];
      // Bolsas con capacidad para las Reservas existentes (Req. 6.12, 6.13, 9.4).
      const cupoExterno = base.politica === 'SOLO_PROPIA' ? 0 : Math.max(1, externas.length) + base.holguraExterna;
      const aforo = internas + cupoExterno + base.holguraInterna;
      const inicio = new Date(AHORA.getTime() + base.inicioEn);
      return {
        evento: {
          id: ID_EVENTO,
          titulo: 'Taller de asistencia',
          descripcion: 'Taller ficticio para la prueba de propiedad.',
          facilitador: { nombre: 'Facilitador Prueba', resena: '' },
          inicio,
          fin: new Date(inicio.getTime() + 2 * UNA_HORA_MS),
          modalidad: base.modalidad,
          ...lugarDe(base.modalidad),
          instrucciones: 'Entrar por la puerta principal con la reserva.',
          aforo,
          politica: base.politica,
          invitadas,
          cupoExterno,
          clubId: CLUB_ANFITRION,
          universidadAnfitriona: base.anfitriona,
          esDemo: true,
        },
        reservas,
        objetivo,
        avances: base.avances,
      };
    }),
  );

/** Repositorio con el club, el organizador anfitrión, los estudiantes, el evento y sus Reservas. */
function prepararRepo(caso: Caso): RepositorioMemoria {
  const repo = new RepositorioMemoria();
  const e = caso.evento;
  repo.clubes.set(CLUB_ANFITRION, {
    id: CLUB_ANFITRION,
    nombre: 'Club Anfitrión Prueba',
    tipo: 'CLUB',
    universidad: e.universidadAnfitriona,
    descripcion: 'Club ficticio de pruebas.',
    enlaces: [],
    esDemo: true,
  });
  repo.cuentas.set(SUB_ORGANIZADOR, {
    sub: SUB_ORGANIZADOR,
    correo: `org@${e.universidadAnfitriona.toLowerCase()}.demo.test`,
    nombre: 'Organizador',
    apellido: 'Prueba',
    universidad: e.universidadAnfitriona,
    rol: 'ORGANIZADOR',
    clubId: CLUB_ANFITRION,
    intereses: [],
    esDemo: true,
    creadoPorRegistro: false,
  });
  let internas = 0;
  let externas = 0;
  caso.reservas.forEach((r, i) => {
    const cuenta: RegistroCuenta = {
      sub: subDe(i),
      correo: `est${i}@${r.universidad.toLowerCase()}.demo.test`,
      nombre: `Estudiante${i}`,
      apellido: 'Prueba',
      universidad: r.universidad,
      rol: 'ESTUDIANTE',
      carrera: 'Ingeniería de Prueba',
      intereses: [],
      esDemo: true,
      creadoPorRegistro: false,
    };
    repo.cuentas.set(cuenta.sub, cuenta);
    const tipo = clasificar(r.universidad, e.universidadAnfitriona);
    if (tipo === 'INTERNA') internas++;
    else externas++;
    const reserva: Reserva = {
      eventoId: e.id,
      sub: cuenta.sub,
      universidadEstudiante: r.universidad,
      universidadAnfitriona: e.universidadAnfitriona,
      tipo,
      creadaEn: new Date(AHORA.getTime() - 4 * UN_DIA_MS + i * UN_MINUTO_MS),
      ...(r.asistenciaPreviaHace !== null ? { asistenciaEn: new Date(AHORA.getTime() - r.asistenciaPreviaHace) } : {}),
      esDemo: false,
    };
    repo.reservas.set(claveReservaMemoria(e.id, cuenta.sub), reserva);
  });
  repo.eventos.set(e.id, { ...e, reservasInternas: internas, reservasExternas: externas });
  return repo;
}

/** App con identidad de prueba (el `sub` viaja como Bearer) y un reloj que la prueba controla. */
function crearApp(repo: RepositorioMemoria, reloj: { ahora: Date }) {
  return createApp({
    repo,
    identidad: async (c) => {
      const h = c.req.header('authorization');
      return h?.startsWith('Bearer ') ? h.slice('Bearer '.length) : null;
    },
    reloj: () => new Date(reloj.ahora.getTime()),
    log: () => {},
    origenWeb: 'http://localhost:5173',
    esperarReintento: async () => {},
  });
}

type App = ReturnType<typeof crearApp>;
const CABECERAS = { authorization: `Bearer ${SUB_ORGANIZADOR}` };

interface RespuestaMarca {
  status: number;
  cambiado: boolean;
  asistencia: string;
}

async function marcar(app: App, reservaId: string): Promise<RespuestaMarca> {
  const res = await app.request(`/club/eventos/${ID_EVENTO}/reservas/${reservaId}/asistencia`, {
    method: 'PUT',
    headers: CABECERAS,
  });
  const cuerpo = (await res.json()) as { cambiado: boolean; asistencia: string };
  return { status: res.status, cambiado: cuerpo.cambiado, asistencia: cuerpo.asistencia };
}

async function obtenerJson(app: App, ruta: string): Promise<unknown> {
  const res = await app.request(ruta, { headers: CABECERAS });
  expect(res.status, `GET ${ruta}`).toBe(200);
  return res.json();
}

/** Reservas del evento guardadas en el repositorio, por `sub`. */
function reservasGuardadas(repo: RepositorioMemoria): Record<string, Reserva> {
  return Object.fromEntries([...repo.reservas.values()].filter((r) => r.eventoId === ID_EVENTO).map((r) => [r.sub, r]));
}

const ETIQUETA = 'Feature: pasate-mvp, Property 14: Marcar asistencia es idempotente';

describe(ETIQUETA, () => {
  it('R11.6 k marcas consecutivas dejan la Reserva, el resto de Reservas y los conteos igual que una sola', async () => {
    // **Validates: Requirements 11.6**
    await fc.assert(
      fc.asyncProperty(arbCaso, async (caso) => {
        const repoA = prepararRepo(caso);
        const repoB = prepararRepo(caso);
        const relojA = { ahora: new Date(AHORA.getTime()) };
        const relojB = { ahora: new Date(AHORA.getTime()) };
        const appA = crearApp(repoA, relojA);
        const appB = crearApp(repoB, relojB);
        const reservaId = subDe(caso.objetivo);
        const previa = caso.reservas[caso.objetivo]!.asistenciaPreviaHace;
        const asistenciaEsperada = new Date(previa !== null ? AHORA.getTime() - previa : AHORA.getTime()).toISOString();

        // A: una sola marca en AHORA.
        const unica = await marcar(appA, reservaId);

        // B: k marcas; la primera en AHORA y cada siguiente con el reloj adelantado.
        const respuestasB: RespuestaMarca[] = [await marcar(appB, reservaId)];
        for (const avance of caso.avances) {
          relojB.ahora = new Date(relojB.ahora.getTime() + avance);
          respuestasB.push(await marcar(appB, reservaId));
        }

        // La primera marca cambia solo si no había Asistencia previa; las siguientes nunca cambian
        // y devuelven la misma marca (Req. 11.5, 11.6).
        expect(unica).toEqual({ status: 200, cambiado: previa === null, asistencia: asistenciaEsperada });
        expect(respuestasB[0]).toEqual(unica);
        for (const r of respuestasB.slice(1)) {
          expect(r).toEqual({ status: 200, cambiado: false, asistencia: asistenciaEsperada });
        }

        // Estado guardado: la Reserva objetivo (con `asistenciaEn`) y el resto, iguales en A y B.
        const guardadasA = reservasGuardadas(repoA);
        const guardadasB = reservasGuardadas(repoB);
        expect(guardadasB).toEqual(guardadasA);
        expect(guardadasB[reservaId]!.asistenciaEn?.toISOString()).toBe(asistenciaEsperada);
        expect(repoB.eventos.get(ID_EVENTO)).toEqual(repoA.eventos.get(ID_EVENTO));

        // Conteos del panel del evento y de Mis eventos, consultados con el mismo reloj en A y B.
        relojA.ahora = new Date(relojB.ahora.getTime());
        const panelA = await obtenerJson(appA, `/club/eventos/${ID_EVENTO}/reservas`);
        const panelB = await obtenerJson(appB, `/club/eventos/${ID_EVENTO}/reservas`);
        expect(panelB).toEqual(panelA);
        const misEventosA = await obtenerJson(appA, '/club/eventos');
        const misEventosB = await obtenerJson(appB, '/club/eventos');
        expect(misEventosB).toEqual(misEventosA);
      }),
      { numRuns: 200 },
    );
  });

  it('R11.6 los generadores producen k > 1, Asistencias previas en la objetivo y Reservas externas', async () => {
    let variasMarcas = 0;
    let previaObjetivo = 0;
    let sinPreviaObjetivo = 0;
    let conExternas = 0;
    for (const caso of await fc.sample(arbCaso, { numRuns: 1000, seed: 20261222 })) {
      if (caso.avances.length > 0) variasMarcas++;
      if (caso.reservas[caso.objetivo]!.asistenciaPreviaHace !== null) previaObjetivo++;
      else sinPreviaObjetivo++;
      if (caso.reservas.some((r) => r.universidad !== caso.evento.universidadAnfitriona)) conExternas++;
    }
    expect(variasMarcas).toBeGreaterThanOrEqual(500);
    expect(previaObjetivo).toBeGreaterThanOrEqual(100);
    expect(sinPreviaObjetivo).toBeGreaterThanOrEqual(100);
    expect(conExternas).toBeGreaterThanOrEqual(100);
  });
});
