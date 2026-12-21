// Prueba de propiedad: las bolsas de cupos no se mezclan ni se sobrepasan y no hay Reservas
// duplicadas (Req. 8.13, 9.3, 9.4). Cada caso usa un repositorio en memoria nuevo con un evento
// futuro sin reservas y un conjunto de estudiantes; una secuencia de intentos (con repeticiones)
// pasa por `POST /eventos/:id/reservas`, en orden o lanzada a la vez con `Promise.all`.
import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  capacidadDeBolsa,
  clasificar,
  MODALIDADES,
  POLITICAS,
  UNIVERSIDADES,
  type Evento,
  type Modalidad,
  type Politica,
  type RegistroCuenta,
  type TipoReserva,
  type Universidad,
} from '@pasate/core';
import { createApp } from '../src/app';
import { RepositorioMemoria } from '../src/repositorio/memoria';

const AHORA = new Date('2026-12-21T15:00:00.000Z');
const UNA_HORA_MS = 60 * 60 * 1000;
const ID_EVENTO = 'evento-bolsas';
const CLUB_ANFITRION = 'club-anfitrion';

interface Caso {
  evento: Evento;
  /** Universidad de cada estudiante; el índice es su identidad (`est-<i>`). */
  estudiantes: Universidad[];
  /** Índices de estudiante en el orden de los intentos, con repeticiones. */
  intentos: number[];
}

/** Sede y Enlace_Acceso coherentes con la Modalidad (Req. 6.9, 6.10). */
function lugarDe(modalidad: Modalidad): Pick<Evento, 'sede' | 'enlaceAcceso'> {
  return {
    ...(modalidad !== 'VIRTUAL' ? { sede: { campus: 'Campus Prueba', lugar: 'Aula 101' } } : {}),
    ...(modalidad !== 'PRESENCIAL' ? { enlaceAcceso: 'https://reunion.demo.test/sala' } : {}),
  };
}

/** ¿La Politica_Inscripcion habilita a un estudiante de la universidad `u`? */
function habilitada(e: Evento, u: Universidad): boolean {
  if (u === e.universidadAnfitriona) return true;
  const politica: Politica = e.politica;
  if (politica === 'SOLO_PROPIA') return false;
  return politica === 'PUBLICO_GENERAL' || e.invitadas.includes(u);
}

const subDe = (i: number) => `est-${i}`;

const arbCaso: fc.Arbitrary<Caso> = fc
  .record({
    anfitriona: fc.constantFrom(...UNIVERSIDADES),
    politica: fc.constantFrom(...POLITICAS),
    modalidad: fc.constantFrom(...MODALIDADES),
    aforo: fc.integer({ min: 1, max: 15 }),
    inicioEn: fc.integer({ min: 1, max: 7 * 24 * UNA_HORA_MS }),
    estudiantes: fc.array(fc.constantFrom(...UNIVERSIDADES), { minLength: 1, maxLength: 12 }),
  })
  .chain((base) => {
    const otras = UNIVERSIDADES.filter((u) => u !== base.anfitriona);
    // Universidades_Invitadas no vacías y sin la anfitriona (Req. 6.14).
    const invitadas: fc.Arbitrary<Universidad[]> =
      base.politica === 'INVITADAS' ? fc.subarray(otras, { minLength: 1 }) : fc.constant([]);
    // Cupo_Externo 0 en Solo_Propia y entre 1 y el Aforo en las demás (Req. 6.12, 6.13).
    const cupoExterno = base.politica === 'SOLO_PROPIA' ? fc.constant(0) : fc.integer({ min: 1, max: base.aforo });
    const intentos = fc.array(fc.integer({ min: 0, max: base.estudiantes.length - 1 }), { minLength: 1, maxLength: 40 });
    return fc.record({ invitadas, cupoExterno, intentos }).map(({ invitadas: inv, cupoExterno: externo, intentos: secuencia }): Caso => {
      const inicio = new Date(AHORA.getTime() + base.inicioEn);
      return {
        evento: {
          id: ID_EVENTO,
          titulo: 'Taller de bolsas',
          descripcion: 'Taller ficticio para la prueba de propiedad.',
          facilitador: { nombre: 'Facilitador Prueba', resena: '' },
          inicio,
          fin: new Date(inicio.getTime() + 2 * UNA_HORA_MS),
          modalidad: base.modalidad,
          ...lugarDe(base.modalidad),
          instrucciones: 'Entrar por la puerta principal con la reserva.',
          aforo: base.aforo,
          politica: base.politica,
          invitadas: inv,
          cupoExterno: externo,
          clubId: CLUB_ANFITRION,
          universidadAnfitriona: base.anfitriona,
          esDemo: true,
        },
        estudiantes: base.estudiantes,
        intentos: secuencia,
      };
    });
  });

/** Repositorio con el club anfitrión, las cuentas de los estudiantes y el evento sin reservas. */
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
  caso.estudiantes.forEach((universidad, i) => {
    const cuenta: RegistroCuenta = {
      sub: subDe(i),
      correo: `est${i}@${universidad.toLowerCase()}.demo.test`,
      nombre: `Estudiante${i}`,
      apellido: 'Prueba',
      universidad,
      rol: 'ESTUDIANTE',
      intereses: [],
      esDemo: true,
      creadoPorRegistro: false,
    };
    repo.cuentas.set(cuenta.sub, cuenta);
  });
  repo.eventos.set(e.id, { ...e, reservasInternas: 0, reservasExternas: 0 });
  return repo;
}

function crearApp(repo: RepositorioMemoria) {
  return createApp({
    repo,
    // Identidad de prueba: el `sub` viaja como Bearer, igual que lo haría un Token_Acceso.
    identidad: async (c) => {
      const h = c.req.header('authorization');
      return h?.startsWith('Bearer ') ? h.slice('Bearer '.length) : null;
    },
    reloj: () => new Date(AHORA.getTime()),
    log: () => {},
    origenWeb: 'http://localhost:5173',
    esperarReintento: async () => {},
  });
}

interface Respuesta {
  estudiante: number;
  status: number;
  codigo?: string;
  tipo?: TipoReserva;
}

async function intentar(app: ReturnType<typeof crearApp>, estudiante: number): Promise<Respuesta> {
  const res = await app.request(`/eventos/${ID_EVENTO}/reservas`, {
    method: 'POST',
    headers: { authorization: `Bearer ${subDe(estudiante)}`, 'content-type': 'application/json' },
    body: '{}',
  });
  const cuerpo = (await res.json()) as { codigo?: string; reserva?: { tipo: TipoReserva } };
  return { estudiante, status: res.status, codigo: cuerpo.codigo, tipo: cuerpo.reserva?.tipo };
}

/** Códigos de rechazo posibles para estudiantes con un evento futuro (403 de política, 409 del resto). */
const RECHAZOS_ESPERADOS: Readonly<Record<string, number>> = {
  SOLO_UNIVERSIDAD_ANFITRIONA: 403,
  UNIVERSIDAD_NO_INVITADA: 403,
  YA_RESERVADO: 409,
  CUPOS_INTERNOS_AGOTADOS: 409,
  CUPOS_EXTERNOS_AGOTADOS: 409,
};

/** Las cuatro condiciones de la Property 11 sobre el estado final y el número exacto de 201 por bolsa. */
function verificarEstadoFinal(caso: Caso, repo: RepositorioMemoria, respuestas: Respuesta[]): void {
  const e = caso.evento;
  const meta = repo.eventos.get(e.id)!;
  const guardadas = [...repo.reservas.values()].filter((r) => r.eventoId === e.id);
  const internas = guardadas.filter((r) => r.tipo === 'INTERNA');
  const externas = guardadas.filter((r) => r.tipo === 'EXTERNA');

  // R8.13 R9.4: cada contador coincide con sus Reservas guardadas y no supera su bolsa.
  expect(meta.reservasInternas).toBe(internas.length);
  expect(meta.reservasExternas).toBe(externas.length);
  expect(meta.reservasInternas).toBeLessThanOrEqual(capacidadDeBolsa(e, 'INTERNA'));
  expect(meta.reservasExternas).toBeLessThanOrEqual(capacidadDeBolsa(e, 'EXTERNA'));

  // R9.3: como máximo una Reserva por estudiante, y como máximo un 201 por estudiante.
  expect(new Set(guardadas.map((r) => r.sub)).size).toBe(guardadas.length);
  const exitos = respuestas.filter((r) => r.status === 201);
  expect(new Set(exitos.map((r) => r.estudiante)).size).toBe(exitos.length);
  expect(exitos.length).toBe(guardadas.length);

  // R8.13: cada Reserva está en la bolsa de su estudiante (interna solo si es de la anfitriona).
  for (const r of guardadas) {
    const i = Number(r.sub.slice('est-'.length));
    expect(r.universidadEstudiante).toBe(caso.estudiantes[i]);
    expect(r.tipo).toBe(clasificar(caso.estudiantes[i]!, e.universidadAnfitriona));
  }
  for (const r of exitos) {
    expect(r.tipo).toBe(clasificar(caso.estudiantes[r.estudiante]!, e.universidadAnfitriona));
  }

  // R9.2 (en memoria): el evento es futuro, parte sin reservas y en memoria no hay conflictos
  // salvo que se inyecten, así que cada bolsa acepta EXACTAMENTE el mínimo entre su capacidad y
  // los estudiantes habilitados distintos que lo intentaron. Una regresión que rechazara
  // reservas válidas (p. ej. 409 de cupos agotados con cupos libres) no cumpliría la igualdad.
  for (const tipo of ['INTERNA', 'EXTERNA'] as const) {
    const candidatos = new Set(
      caso.intentos.filter((i) => {
        const u = caso.estudiantes[i]!;
        return habilitada(e, u) && clasificar(u, e.universidadAnfitriona) === tipo;
      }),
    );
    const esperado = Math.min(candidatos.size, capacidadDeBolsa(e, tipo));
    expect(exitos.filter((r) => r.tipo === tipo).length, `201 de la bolsa ${tipo}`).toBe(esperado);
    expect(guardadas.filter((r) => r.tipo === tipo).length).toBe(esperado);
  }

  // Todo rechazo es un Motivo_Restriccion esperado con su estado.
  for (const r of respuestas.filter((x) => x.status !== 201)) {
    expect(RECHAZOS_ESPERADOS[r.codigo ?? ''], `rechazo inesperado ${r.status} ${r.codigo}`).toBe(r.status);
  }
}

const ETIQUETA = 'Feature: pasate-mvp, Property 11: Las bolsas nunca se mezclan ni se sobrepasan, y no hay duplicados';

describe(ETIQUETA, () => {
  it('R8.13 R9.3 R9.4 intentos secuenciales: cada 201 sube solo su bolsa y los rechazos no cambian nada', async () => {
    // **Validates: Requirements 8.13, 9.3, 9.4**
    await fc.assert(
      fc.asyncProperty(arbCaso, async (caso) => {
        const repo = prepararRepo(caso);
        const app = crearApp(repo);
        const respuestas: Respuesta[] = [];
        for (const i of caso.intentos) {
          const antes = structuredClone(repo.eventos.get(ID_EVENTO)!);
          const reservasAntes = repo.reservas.size;
          const r = await intentar(app, i);
          respuestas.push(r);
          const despues = repo.eventos.get(ID_EVENTO)!;
          if (r.status === 201) {
            // Invariante incremental: solo el contador de su bolsa sube en 1.
            const campo = r.tipo === 'INTERNA' ? 'reservasInternas' : 'reservasExternas';
            const otro = r.tipo === 'INTERNA' ? 'reservasExternas' : 'reservasInternas';
            expect(despues[campo]).toBe(antes[campo] + 1);
            expect(despues[otro]).toBe(antes[otro]);
            expect(repo.reservas.size).toBe(reservasAntes + 1);
          } else {
            expect(despues).toEqual(antes);
            expect(repo.reservas.size).toBe(reservasAntes);
          }
        }
        verificarEstadoFinal(caso, repo, respuestas);
      }),
      { numRuns: 200 },
    );
  });

  it('R8.13 R9.3 R9.4 intentos simultáneos con Promise.all: sin sobreventa, mezcla ni duplicados', async () => {
    // **Validates: Requirements 8.13, 9.3, 9.4**
    await fc.assert(
      fc.asyncProperty(arbCaso, async (caso) => {
        const repo = prepararRepo(caso);
        const app = crearApp(repo);
        const respuestas = await Promise.all(caso.intentos.map((i) => intentar(app, i)));
        const meta = repo.eventos.get(ID_EVENTO)!;
        // Cada 201 corresponde a exactamente un incremento de su bolsa.
        expect(respuestas.filter((r) => r.status === 201 && r.tipo === 'INTERNA').length).toBe(meta.reservasInternas);
        expect(respuestas.filter((r) => r.status === 201 && r.tipo === 'EXTERNA').length).toBe(meta.reservasExternas);
        verificarEstadoFinal(caso, repo, respuestas);
      }),
      { numRuns: 200 },
    );
  });

  it('R9.4 los generadores producen bolsas agotadas, duplicados y estudiantes no habilitados', async () => {
    let agotada = 0;
    let repetidos = 0;
    let noHabilitados = 0;
    for (const caso of await fc.sample(arbCaso, { numRuns: 1000, seed: 20261222 })) {
      const e = caso.evento;
      const distintos = [...new Set(caso.intentos)];
      if (distintos.length < caso.intentos.length) repetidos++;
      if (distintos.some((i) => !habilitada(e, caso.estudiantes[i]!))) noHabilitados++;
      const demanda = (tipo: TipoReserva) =>
        distintos.filter((i) => {
          const u = caso.estudiantes[i]!;
          return habilitada(e, u) && clasificar(u, e.universidadAnfitriona) === tipo;
        }).length;
      if ((['INTERNA', 'EXTERNA'] as const).some((t) => demanda(t) > capacidadDeBolsa(e, t))) agotada++;
    }
    expect(agotada).toBeGreaterThanOrEqual(100);
    expect(repetidos).toBeGreaterThanOrEqual(100);
    expect(noHabilitados).toBeGreaterThanOrEqual(100);
  });
});
