// Prueba de propiedad de la coherencia de conteos del Panel_Organizador (Req. 12.4–12.8).
// El oráculo es independiente del código bajo prueba: filtra por `eventoId` y compara la
// Universidad del estudiante con la anfitriona del Evento, sin usar `clasificar` ni
// `calcularConteosEvento` para calcular el valor esperado.
import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { calcularConteosEvento, sumarConteos, type ConteoReservas, type ConteosEvento } from './conteos';
import { POLITICAS, TIPOS_RESERVA, UNIVERSIDADES, type Evento, type Reserva, type Universidad } from './tipos';

type EventoPrueba = Pick<Evento, 'id' | 'aforo' | 'cupoExterno' | 'universidadAnfitriona'>;

const CREADA_EN = new Date('2026-12-15T15:00:00.000Z');
const ASISTENCIA_EN = new Date('2026-12-21T16:00:00.000Z');
const OTROS_EVENTOS = ['ev-otro-1', 'ev-otro-2'] as const;

/** Evento con aforo 1..50 y Cupo_Externo coherente con su Politica_Inscripcion (Req. 6.12, 6.13). */
function arbEvento(id: string): fc.Arbitrary<EventoPrueba> {
  return fc
    .record({
      universidadAnfitriona: fc.constantFrom(...UNIVERSIDADES),
      aforo: fc.integer({ min: 1, max: 50 }),
      politica: fc.constantFrom(...POLITICAS),
    })
    .chain(({ universidadAnfitriona, aforo, politica }) =>
      (politica === 'SOLO_PROPIA' ? fc.constant(0) : fc.integer({ min: 1, max: aforo })).map(
        (cupoExterno): EventoPrueba => ({ id, aforo, cupoExterno, universidadAnfitriona }),
      ),
    );
}

/**
 * Reserva arbitraria para `eventoIds`. Para cubrir datos inconsistentes, `tipo` y la anfitriona
 * copiada en la Reserva son arbitrarios: los conteos deben depender solo de `eventoId`,
 * `universidadEstudiante` y la anfitriona del Evento.
 */
function arbReserva(eventoIds: readonly string[]): fc.Arbitrary<Reserva> {
  return fc
    .record({
      eventoId: fc.constantFrom(...eventoIds),
      sub: fc.uuid(),
      universidadEstudiante: fc.constantFrom(...UNIVERSIDADES),
      universidadAnfitriona: fc.constantFrom(...UNIVERSIDADES),
      tipo: fc.constantFrom(...TIPOS_RESERVA),
      asistio: fc.boolean(),
    })
    .map(({ asistio, ...r }): Reserva => ({
      ...r,
      creadaEn: CREADA_EN,
      ...(asistio ? { asistenciaEn: ASISTENCIA_EN } : {}),
      esDemo: true,
    }));
}

/** Un Evento con reservas suyas y de otros Eventos mezcladas. */
const arbEventoConReservas = arbEvento('ev-bajo-prueba').chain((evento) =>
  fc.record({
    evento: fc.constant(evento),
    reservas: fc.array(arbReserva([evento.id, evento.id, ...OTROS_EVENTOS]), { maxLength: 40 }),
  }),
);

/**
 * Variante coherente: reservas que la reserva atómica podría haber producido (como máximo
 * Cupo_Interno internas y Cupo_Externo externas, `tipo` y anfitriona copiada correctos).
 */
const arbEventoCoherente = arbEvento('ev-coherente').chain((evento) => {
  const otras = UNIVERSIDADES.filter((u) => u !== evento.universidadAnfitriona);
  const reserva = (universidadEstudiante: Universidad, asistio: boolean, i: number): Reserva => ({
    eventoId: evento.id,
    sub: `sub-${i}`,
    universidadEstudiante,
    universidadAnfitriona: evento.universidadAnfitriona,
    tipo: universidadEstudiante === evento.universidadAnfitriona ? 'INTERNA' : 'EXTERNA',
    creadaEn: CREADA_EN,
    ...(asistio ? { asistenciaEn: ASISTENCIA_EN } : {}),
    esDemo: true,
  });
  return fc
    .record({
      internas: fc.array(fc.boolean(), { maxLength: evento.aforo - evento.cupoExterno }),
      externas: fc.array(fc.record({ u: fc.constantFrom(...otras), asistio: fc.boolean() }), {
        maxLength: evento.cupoExterno,
      }),
    })
    .map(({ internas, externas }) => ({
      evento,
      reservas: [
        ...internas.map((asistio, i) => reserva(evento.universidadAnfitriona, asistio, i)),
        ...externas.map(({ u, asistio }, i) => reserva(u, asistio, internas.length + i)),
      ],
    }));
});

/** Club con 0..6 Eventos (ids distintos) y todas sus reservas en una sola lista. */
const arbClub = fc
  .integer({ min: 0, max: 6 })
  .chain((n) => {
    const ids = Array.from({ length: n }, (_, i) => `ev-club-${i}`);
    return fc.record({
      eventos: fc.tuple(...ids.map((id) => arbEvento(id))),
      reservas: n === 0 ? fc.constant([]) : fc.array(arbReserva([...ids, ...OTROS_EVENTOS]), { maxLength: 60 }),
    });
  })
  .map(({ eventos, reservas }) => ({ eventos: eventos as EventoPrueba[], reservas }));

/** Oráculo independiente de los conteos de un Evento. */
function oraculo(evento: EventoPrueba, reservas: readonly Reserva[]): ConteosEvento {
  const propias = reservas.filter((r) => r.eventoId === evento.id);
  const externas = propias.filter((r) => r.universidadEstudiante !== evento.universidadAnfitriona);
  const internas = propias.filter((r) => r.universidadEstudiante === evento.universidadAnfitriona);
  const asistidas = (lista: readonly Reserva[]) => lista.filter((r) => r.asistenciaEn !== undefined).length;
  const porUniversidad = {} as Record<Universidad, ConteoReservas>;
  for (const u of UNIVERSIDADES) {
    const deU = externas.filter((r) => r.universidadEstudiante === u);
    porUniversidad[u] = { reservas: deU.length, asistencias: asistidas(deU) };
  }
  return {
    ofrecidos: evento.cupoExterno,
    reservasExternas: externas.length,
    asistenciasExternas: asistidas(externas),
    porUniversidad,
    internas: { reservas: internas.length, asistencias: asistidas(internas) },
  };
}

/** Suma campo a campo escrita en la prueba, sin usar `sumarConteos`. */
function sumaCampoACampo(lista: readonly ConteosEvento[]): ConteosEvento {
  const total = (f: (c: ConteosEvento) => number) => lista.reduce((s, c) => s + f(c), 0);
  const porUniversidad = {} as Record<Universidad, ConteoReservas>;
  for (const u of UNIVERSIDADES) {
    porUniversidad[u] = {
      reservas: total((c) => c.porUniversidad[u].reservas),
      asistencias: total((c) => c.porUniversidad[u].asistencias),
    };
  }
  return {
    ofrecidos: total((c) => c.ofrecidos),
    reservasExternas: total((c) => c.reservasExternas),
    asistenciasExternas: total((c) => c.asistenciasExternas),
    porUniversidad,
    internas: { reservas: total((c) => c.internas.reservas), asistencias: total((c) => c.internas.asistencias) },
  };
}

/** Invariantes de R12.6 y R12.7 que no dependen de que los datos sean coherentes. */
function comprobarInvariantes(c: ConteosEvento): void {
  expect(c.asistenciasExternas).toBeLessThanOrEqual(c.reservasExternas);
  const filas = UNIVERSIDADES.map((u) => c.porUniversidad[u]);
  expect(filas.reduce((s, f) => s + f.reservas, 0)).toBe(c.reservasExternas);
  expect(filas.reduce((s, f) => s + f.asistencias, 0)).toBe(c.asistenciasExternas);
  for (const f of filas) expect(f.asistencias).toBeLessThanOrEqual(f.reservas);
}

describe('Feature: pasate-mvp, Property 15: Los conteos del evento y del club son coherentes', () => {
  it('R12.4 R12.5 R12.6 R12.7 calcularConteosEvento coincide con el oráculo y respeta los invariantes', async () => {
    // **Validates: Requirements 12.4, 12.5, 12.6, 12.7**
    // En fast-check 5, `assert` devuelve una promesa: sin `await` un fallo no haría fallar la prueba.
    await fc.assert(
      fc.property(arbEventoConReservas, ({ evento, reservas }) => {
        const conteos = calcularConteosEvento(evento, reservas);
        expect(conteos).toEqual(oraculo(evento, reservas));
        // R12.4: los ofrecidos son el Cupo_Externo configurado, sin restar reservas.
        expect(conteos.ofrecidos).toBe(evento.cupoExterno);
        comprobarInvariantes(conteos);
        // Las internas solo aparecen en `internas`: la anfitriona no tiene fila externa y
        // internas + externas son exactamente las reservas del Evento.
        expect(conteos.porUniversidad[evento.universidadAnfitriona]).toEqual({ reservas: 0, asistencias: 0 });
        const propias = reservas.filter((r) => r.eventoId === evento.id).length;
        expect(conteos.internas.reservas + conteos.reservasExternas).toBe(propias);
      }),
      { numRuns: 200 },
    );
  });

  it('R12.6 con reservas coherentes, reservasExternas ≤ ofrecidos', async () => {
    // **Validates: Requirements 12.6**
    // `reservasExternas ≤ ofrecidos` no es propiedad de la función pura con reservas arbitrarias:
    // la garantiza la reserva atómica (Property 11). Aquí se comprueba con reservas que respetan
    // las bolsas, que es lo que la transacción de reserva deja almacenado.
    await fc.assert(
      fc.property(arbEventoCoherente, ({ evento, reservas }) => {
        const conteos = calcularConteosEvento(evento, reservas);
        expect(conteos).toEqual(oraculo(evento, reservas));
        comprobarInvariantes(conteos);
        expect(conteos.reservasExternas).toBeLessThanOrEqual(conteos.ofrecidos);
        expect(conteos.internas.reservas).toBeLessThanOrEqual(evento.aforo - evento.cupoExterno);
      }),
      { numRuns: 200 },
    );
  });

  it('R12.8 sumarConteos es la suma campo a campo de los conteos de cada Evento del Club', async () => {
    // **Validates: Requirements 12.8**
    await fc.assert(
      fc.property(arbClub, ({ eventos, reservas }) => {
        const porEvento = eventos.map((e) => calcularConteosEvento(e, reservas));
        const resumen = sumarConteos(porEvento);
        expect(resumen).toEqual(sumaCampoACampo(porEvento));
        // El resumen también coincide con el oráculo aplicado a los datos crudos.
        expect(resumen).toEqual(sumaCampoACampo(eventos.map((e) => oraculo(e, reservas))));
        comprobarInvariantes(resumen);
      }),
      { numRuns: 200 },
    );
  });
});
