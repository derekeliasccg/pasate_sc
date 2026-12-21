// Prueba de propiedad: el Estado_Elegibilidad que muestra la ficha coincide con el resultado de
// `POST /eventos/:id/reservas` (Req. 7.6, 8.12, 20.3). Cada caso usa un repositorio en memoria
// nuevo, un reloj fijo y una identidad de prueba que resuelve siempre el `sub` de la cuenta.
import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  capacidadDeBolsa,
  clasificar,
  ESTADO_HTTP_MOTIVO,
  evaluarElegibilidad,
  MODALIDADES,
  POLITICAS,
  UNIVERSIDADES,
  type Club,
  type Evento,
  type Modalidad,
  type Politica,
  type RegistroCuenta,
  type Reserva,
  type Rol,
  type TipoReserva,
  type Universidad,
} from '@pasate/core';
import { createApp } from '../src/app';
import { claveReservaMemoria, RepositorioMemoria } from '../src/repositorio/memoria';
import type { EventoConCupos } from '../src/repositorio/tipos';

const AHORA = new Date('2026-12-21T15:00:00.000Z');
const UN_DIA_MS = 24 * 60 * 60 * 1000;
const SUB = 'sub-sesion-prueba';
const ID_EVENTO = 'evento-prueba';
const CLUB_ANFITRION = 'club-anfitrion';
const CLUB_OTRO = 'club-otro';

interface Caso {
  rol: Rol;
  universidad: Universidad;
  /** El organizador pertenece al Club_Anfitrion o a otro club. */
  organizadorAnfitrion: boolean;
  evento: Evento;
  reservasInternas: number;
  reservasExternas: number;
  /** La propia cuenta ya tiene una Reserva en el evento (cuenta dentro de los contadores). */
  reservaPropia: boolean;
}

interface ElegibilidadRespuesta {
  estado: string;
  motivo?: string;
  texto?: string;
  tipo?: string;
  disponibles: number | null;
}

/** Ocupación de una bolsa entre 0 y `max`, con la bolsa llena como caso frecuente. */
function ocupacion(max: number): fc.Arbitrary<number> {
  if (max <= 0) return fc.constant(0);
  return fc.oneof(
    { arbitrary: fc.constant(max), weight: 1 },
    { arbitrary: fc.integer({ min: 0, max }), weight: 3 },
  );
}

/**
 * Desplazamiento del inicio respecto de `ahora`: antes, el borde exacto y después. Los eventos
 * futuros pesan más para que los demás motivos y PUEDE_RESERVAR aparezcan con frecuencia.
 */
const desplazamientoInicio = fc.oneof(
  { arbitrary: fc.constant(0), weight: 1 },
  { arbitrary: fc.constant(-1), weight: 1 },
  { arbitrary: fc.constant(1), weight: 1 },
  { arbitrary: fc.integer({ min: -7 * UN_DIA_MS, max: -1 }), weight: 1 },
  { arbitrary: fc.integer({ min: 1, max: 7 * UN_DIA_MS }), weight: 12 },
);

/** Rol de la cuenta: mayoría de estudiantes, porque NO_ES_ESTUDIANTE tapa todos los demás motivos. */
const arbRol: fc.Arbitrary<Rol> = fc.oneof(
  { arbitrary: fc.constant<Rol>('ESTUDIANTE'), weight: 4 },
  { arbitrary: fc.constant<Rol>('ORGANIZADOR'), weight: 1 },
);

/** Sede y Enlace_Acceso coherentes con la Modalidad (Req. 6.9, 6.10). */
function lugarDe(modalidad: Modalidad): Pick<Evento, 'sede' | 'enlaceAcceso'> {
  return {
    ...(modalidad !== 'VIRTUAL' ? { sede: { campus: 'Campus Prueba', lugar: 'Aula 101' } } : {}),
    ...(modalidad !== 'PRESENCIAL' ? { enlaceAcceso: 'https://reunion.demo.test/sala' } : {}),
  };
}

/** ¿La política del evento habilita a la universidad? (para que una reserva previa sea coherente). */
function habilitada(politica: Politica, invitadas: Universidad[], anfitriona: Universidad, u: Universidad): boolean {
  if (u === anfitriona) return true;
  if (politica === 'SOLO_PROPIA') return false;
  return politica === 'PUBLICO_GENERAL' || invitadas.includes(u);
}

const arbCaso: fc.Arbitrary<Caso> = fc
  .record({
    rol: arbRol,
    universidad: fc.constantFrom(...UNIVERSIDADES),
    organizadorAnfitrion: fc.boolean(),
    anfitriona: fc.constantFrom(...UNIVERSIDADES),
    politica: fc.constantFrom(...POLITICAS),
    modalidad: fc.constantFrom(...MODALIDADES),
    aforo: fc.integer({ min: 1, max: 20 }),
    desplazamiento: desplazamientoInicio,
    // Una reserva propia previa en 1 de cada 4 casos; YA_RESERVADO tapa los motivos de cupos.
    quiereReservaPropia: fc.oneof({ arbitrary: fc.constant(true), weight: 1 }, { arbitrary: fc.constant(false), weight: 3 }),
  })
  .chain((base) => {
    const otras = UNIVERSIDADES.filter((u) => u !== base.anfitriona);
    // Universidades_Invitadas no vacías y sin la anfitriona (Req. 6.14).
    const invitadas: fc.Arbitrary<Universidad[]> =
      base.politica === 'INVITADAS' ? fc.subarray(otras, { minLength: 1 }) : fc.constant([]);
    // Cupo_Externo 0 en Solo_Propia y entre 1 y el Aforo en las demás (Req. 6.12, 6.13).
    const cupoExterno = base.politica === 'SOLO_PROPIA' ? fc.constant(0) : fc.integer({ min: 1, max: base.aforo });
    return fc.record({ invitadas, cupoExterno }).chain(({ invitadas: inv, cupoExterno: externo }) => {
      const inicio = new Date(AHORA.getTime() + base.desplazamiento);
      const evento: Evento = {
        id: ID_EVENTO,
        titulo: 'Taller de propiedades',
        descripcion: 'Taller ficticio para la prueba de propiedad.',
        facilitador: { nombre: 'Facilitadora Prueba', resena: '' },
        inicio,
        fin: new Date(inicio.getTime() + 2 * 60 * 60 * 1000),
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
      };
      // Solo un Estudiante habilitado por la política, con al menos un cupo en su bolsa, pudo reservar antes.
      const tipoPropio = clasificar(base.universidad, base.anfitriona);
      const reservaPropia =
        base.quiereReservaPropia &&
        base.rol === 'ESTUDIANTE' &&
        habilitada(base.politica, inv, base.anfitriona, base.universidad) &&
        capacidadDeBolsa(evento, tipoPropio) >= 1;
      const propiaInterna = reservaPropia && tipoPropio === 'INTERNA' ? 1 : 0;
      const propiaExterna = reservaPropia && tipoPropio === 'EXTERNA' ? 1 : 0;
      return fc
        .record({
          internas: ocupacion(capacidadDeBolsa(evento, 'INTERNA') - propiaInterna),
          externas: ocupacion(capacidadDeBolsa(evento, 'EXTERNA') - propiaExterna),
        })
        .map(
          ({ internas, externas }): Caso => ({
            rol: base.rol,
            universidad: base.universidad,
            organizadorAnfitrion: base.organizadorAnfitrion,
            evento,
            // Contadores coherentes: reservas de otros estudiantes más la propia, si existe.
            reservasInternas: internas + propiaInterna,
            reservasExternas: externas + propiaExterna,
            reservaPropia,
          }),
        );
    });
  });

function reserva(e: Evento, sub: string, universidad: Universidad, tipo: TipoReserva): Reserva {
  return {
    eventoId: e.id,
    sub,
    universidadEstudiante: universidad,
    universidadAnfitriona: e.universidadAnfitriona,
    tipo,
    creadaEn: new Date(AHORA.getTime() - UN_DIA_MS),
    esDemo: true,
  };
}

/** Repositorio en memoria con el club anfitrión, la cuenta de la sesión, el evento y sus reservas. */
function prepararRepo(caso: Caso): { repo: RepositorioMemoria; cuenta: RegistroCuenta } {
  const repo = new RepositorioMemoria();
  const e = caso.evento;
  const club = (id: string, universidad: Universidad): Club => ({
    id,
    nombre: `Club ${id}`,
    tipo: 'CLUB',
    universidad,
    descripcion: 'Club ficticio de pruebas.',
    enlaces: [],
    esDemo: true,
  });
  repo.clubes.set(CLUB_ANFITRION, club(CLUB_ANFITRION, e.universidadAnfitriona));
  repo.clubes.set(CLUB_OTRO, club(CLUB_OTRO, caso.universidad));

  const cuenta: RegistroCuenta = {
    sub: SUB,
    correo: 'sesion.prueba@espol.demo.test',
    nombre: 'Sesión',
    apellido: 'Prueba',
    universidad: caso.universidad,
    rol: caso.rol,
    ...(caso.rol === 'ORGANIZADOR' ? { clubId: caso.organizadorAnfitrion ? CLUB_ANFITRION : CLUB_OTRO } : {}),
    intereses: [],
    esDemo: true,
    creadoPorRegistro: false,
  };
  repo.cuentas.set(SUB, cuenta);

  const conCupos: EventoConCupos = { ...e, reservasInternas: caso.reservasInternas, reservasExternas: caso.reservasExternas };
  repo.eventos.set(e.id, conCupos);

  // Reservas de otros estudiantes; los externos salen de universidades habilitadas por la política.
  const tipoPropio = clasificar(caso.universidad, e.universidadAnfitriona);
  const visitantes = e.politica === 'INVITADAS' ? e.invitadas : UNIVERSIDADES.filter((u) => u !== e.universidadAnfitriona);
  const otrasInternas = caso.reservasInternas - (caso.reservaPropia && tipoPropio === 'INTERNA' ? 1 : 0);
  const otrasExternas = caso.reservasExternas - (caso.reservaPropia && tipoPropio === 'EXTERNA' ? 1 : 0);
  for (let i = 0; i < otrasInternas; i++) {
    repo.reservas.set(claveReservaMemoria(e.id, `otro-int-${i}`), reserva(e, `otro-int-${i}`, e.universidadAnfitriona, 'INTERNA'));
  }
  for (let i = 0; i < otrasExternas; i++) {
    const u = visitantes[i % visitantes.length]!;
    repo.reservas.set(claveReservaMemoria(e.id, `otro-ext-${i}`), reserva(e, `otro-ext-${i}`, u, 'EXTERNA'));
  }
  if (caso.reservaPropia) {
    repo.reservas.set(claveReservaMemoria(e.id, SUB), reserva(e, SUB, caso.universidad, tipoPropio));
  }
  return { repo, cuenta };
}

function crearAppCaso(repo: RepositorioMemoria) {
  return createApp({
    repo,
    // Identidad de prueba: la sesión es siempre la cuenta del caso, sin token ni reloj real.
    identidad: async () => SUB,
    reloj: () => new Date(AHORA.getTime()),
    log: () => {},
    origenWeb: 'http://localhost:5173',
    esperarReintento: async () => {},
  });
}

/** Etiqueta del resultado de la elegibilidad: el estado, o el motivo si no puede reservar. */
function etiqueta(e: { estado: string; motivo?: string }): string {
  return e.estado === 'NO_PUEDE_RESERVAR' ? e.motivo! : e.estado;
}

/** Ejecuta un caso: GET de la ficha, POST de la reserva y comparación. Devuelve la etiqueta obtenida. */
async function verificarCaso(caso: Caso): Promise<string> {
  const { repo, cuenta } = prepararRepo(caso);
  const app = crearAppCaso(repo);
  const e = caso.evento;

  // Lo que dice el Modulo_Reglas sobre el estado guardado.
  const esperado = evaluarElegibilidad(cuenta, e, caso, caso.reservaPropia, AHORA);

  const resFicha = await app.request(`/eventos/${e.id}`);
  expect(resFicha.status).toBe(200);
  const ficha = ((await resFicha.json()) as { evento: { elegibilidad: ElegibilidadRespuesta } }).evento.elegibilidad;
  expect(etiqueta(ficha)).toBe(etiqueta(esperado));

  const antes = structuredClone(repo.eventos.get(e.id)!);
  const clavesAntes = [...repo.reservas.keys()].sort();

  const res = await app.request(`/eventos/${e.id}/reservas`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: '{}',
  });
  const cuerpo = (await res.json()) as Record<string, unknown>;
  const despues = repo.eventos.get(e.id)!;

  if (ficha.estado === 'PUEDE_RESERVAR') {
    expect(res.status).toBe(201);
    const tipo = ficha.tipo as TipoReserva;
    expect((cuerpo.reserva as { tipo: string }).tipo).toBe(tipo);
    const campo = tipo === 'INTERNA' ? 'reservasInternas' : 'reservasExternas';
    const otro = tipo === 'INTERNA' ? 'reservasExternas' : 'reservasInternas';
    expect(despues[campo]).toBe(antes[campo] + 1);
    expect(despues[otro]).toBe(antes[otro]);
    expect(repo.reservas.size).toBe(clavesAntes.length + 1);
    expect(repo.reservas.get(claveReservaMemoria(e.id, SUB))).toMatchObject({ sub: SUB, tipo });
    // Req. 8.12: Instrucciones_Visitantes, Sede y, si aplica, Enlace_Acceso.
    expect(cuerpo.instrucciones).toBe(e.instrucciones);
    expect(cuerpo.sede).toEqual(e.sede);
    expect(cuerpo.enlaceAcceso).toBe(e.modalidad === 'PRESENCIAL' ? undefined : e.enlaceAcceso);
  } else {
    // YA_RESERVADO o NO_PUEDE_RESERVAR(M): `codigo` = motivo con el estado de ESTADO_HTTP_MOTIVO (Req. 20.3).
    const motivo = ficha.estado === 'YA_RESERVADO' ? 'YA_RESERVADO' : ficha.motivo!;
    expect(res.status).toBe(ESTADO_HTTP_MOTIVO[motivo as keyof typeof ESTADO_HTTP_MOTIVO]);
    expect(cuerpo).toMatchObject({ codigo: motivo, mensaje: ficha.texto });
    expect(Object.keys(cuerpo).sort()).toEqual(['codigo', 'idSolicitud', 'mensaje']);
    // Sin reservas nuevas ni cambio de contadores (Req. 8.10, 9.5).
    expect([...repo.reservas.keys()].sort()).toEqual(clavesAntes);
    expect(despues).toEqual(antes);
  }
  return etiqueta(ficha);
}

/** Los 8 resultados posibles: PUEDE_RESERVAR, YA_RESERVADO y los seis motivos de NO_PUEDE_RESERVAR. */
const RESULTADOS_ESPERADOS = [
  'PUEDE_RESERVAR',
  'YA_RESERVADO',
  'NO_ES_ESTUDIANTE',
  'EVENTO_INICIADO',
  'SOLO_UNIVERSIDAD_ANFITRIONA',
  'UNIVERSIDAD_NO_INVITADA',
  'CUPOS_INTERNOS_AGOTADOS',
  'CUPOS_EXTERNOS_AGOTADOS',
] as const;

describe('Feature: pasate-mvp, Property 6: El estado mostrado coincide con el resultado de reservar', () => {
  it('R7.6 R8.12 R20.3 la elegibilidad de la ficha predice el estado, el codigo y los cambios de la reserva', async () => {
    // **Validates: Requirements 7.6, 8.12, 20.3**
    // En fast-check 5, `assert` devuelve una promesa: sin `await` un fallo no haría fallar la prueba.
    await fc.assert(
      fc.asyncProperty(arbCaso, async (caso) => {
        await verificarCaso(caso);
      }),
      { numRuns: 200 },
    );
  });

  it('R7.6 los generadores producen los 8 resultados posibles', async () => {
    const conteo = new Map<string, number>();
    // En fast-check 5, `sample` devuelve una promesa.
    for (const caso of await fc.sample(arbCaso, { numRuns: 2000, seed: 20261222 })) {
      const cuenta = { sub: SUB, universidad: caso.universidad, rol: caso.rol };
      const r = etiqueta(evaluarElegibilidad(cuenta, caso.evento, caso, caso.reservaPropia, AHORA));
      conteo.set(r, (conteo.get(r) ?? 0) + 1);
    }
    for (const r of RESULTADOS_ESPERADOS) {
      expect(conteo.get(r) ?? 0, `sin muestras de ${r}`).toBeGreaterThanOrEqual(10);
    }
  });
});
