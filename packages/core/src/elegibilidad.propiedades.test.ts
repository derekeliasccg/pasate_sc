// Prueba de propiedad de la precedencia de Motivos_Restriccion (Req. 8.2–8.9).
// El modelo de referencia es independiente del código bajo prueba: no usa `clasificar`
// ni `capacidadDeBolsa`, sino siete predicados explícitos evaluados en orden.
import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { evaluarElegibilidad, type EventoElegible } from './elegibilidad';
import {
  POLITICAS,
  ROLES,
  UNIVERSIDADES,
  type CuentaAutorizada,
  type Elegibilidad,
  type EstadoCupos,
  type Motivo,
  type TipoReserva,
  type Universidad,
} from './tipos';

interface Caso {
  cuenta: CuentaAutorizada;
  evento: EventoElegible;
  cupos: EstadoCupos;
  yaReservado: boolean;
  ahora: Date;
}

type Resultado =
  | { estado: 'PUEDE_RESERVAR'; tipo: TipoReserva; disponibles: number }
  | { estado: 'YA_RESERVADO' }
  | { estado: 'NO_PUEDE_RESERVAR'; motivo: Motivo };

const UN_DIA_MS = 24 * 60 * 60 * 1000;

/** Ocupación de una bolsa entre 0 y su capacidad, con la bolsa llena como caso frecuente. */
function ocupacion(capacidad: number): fc.Arbitrary<number> {
  return fc.oneof(
    { arbitrary: fc.constant(capacidad), weight: 1 },
    { arbitrary: fc.integer({ min: 0, max: capacidad }), weight: 3 },
  );
}

/** Desplazamiento del inicio respecto de `ahora`: antes, el borde exacto y después. */
const desplazamientoInicio = fc.oneof(
  fc.constant(0),
  fc.constant(-1),
  fc.constant(1),
  fc.integer({ min: -7 * UN_DIA_MS, max: -1 }),
  fc.integer({ min: 1, max: 7 * UN_DIA_MS }),
);

const arbCaso: fc.Arbitrary<Caso> = fc
  .record({
    universidad: fc.constantFrom(...UNIVERSIDADES),
    rol: fc.constantFrom(...ROLES),
    anfitriona: fc.constantFrom(...UNIVERSIDADES),
    politica: fc.constantFrom(...POLITICAS),
    aforo: fc.integer({ min: 1, max: 50 }),
    ahora: fc.date({
      min: new Date('2026-01-01T00:00:00.000Z'),
      max: new Date('2027-12-31T00:00:00.000Z'),
      noInvalidDate: true,
    }),
    desplazamiento: desplazamientoInicio,
    yaReservado: fc.boolean(),
  })
  .chain((base) => {
    const otras = UNIVERSIDADES.filter((u) => u !== base.anfitriona);
    const invitadas: fc.Arbitrary<Universidad[]> =
      base.politica === 'INVITADAS' ? fc.subarray(otras) : fc.constant([]);
    const cupoExterno =
      base.politica === 'SOLO_PROPIA' ? fc.constant(0) : fc.integer({ min: 1, max: base.aforo });
    return fc.record({ invitadas, cupoExterno }).chain(({ invitadas: inv, cupoExterno: externo }) =>
      fc
        .record({
          reservasInternas: ocupacion(base.aforo - externo),
          reservasExternas: ocupacion(externo),
        })
        .map(
          (cupos): Caso => ({
            cuenta: { sub: 'sub-prueba', universidad: base.universidad, rol: base.rol },
            evento: {
              inicio: new Date(base.ahora.getTime() + base.desplazamiento),
              politica: base.politica,
              invitadas: inv,
              universidadAnfitriona: base.anfitriona,
              aforo: base.aforo,
              cupoExterno: externo,
            },
            cupos,
            yaReservado: base.yaReservado,
            ahora: base.ahora,
          }),
        ),
    );
  });

/** Modelo de referencia: siete predicados independientes, devuelve el primero verdadero. */
function modeloReferencia({ cuenta, evento, cupos, yaReservado, ahora }: Caso): Resultado {
  const esExterno = cuenta.universidad !== evento.universidadAnfitriona;
  const libresInternos = evento.aforo - evento.cupoExterno - cupos.reservasInternas;
  const libresExternos = evento.cupoExterno - cupos.reservasExternas;

  const predicados: readonly [Motivo, boolean][] = [
    ['NO_ES_ESTUDIANTE', cuenta.rol !== 'ESTUDIANTE'],
    ['EVENTO_INICIADO', evento.inicio.getTime() <= ahora.getTime()],
    ['SOLO_UNIVERSIDAD_ANFITRIONA', esExterno && evento.politica === 'SOLO_PROPIA'],
    [
      'UNIVERSIDAD_NO_INVITADA',
      esExterno && evento.politica === 'INVITADAS' && !evento.invitadas.includes(cuenta.universidad),
    ],
    ['YA_RESERVADO', yaReservado],
    ['CUPOS_INTERNOS_AGOTADOS', !esExterno && libresInternos <= 0],
    ['CUPOS_EXTERNOS_AGOTADOS', esExterno && libresExternos <= 0],
  ];

  const primero = predicados.find(([, aplica]) => aplica);
  if (primero) {
    const [motivo] = primero;
    return motivo === 'YA_RESERVADO' ? { estado: 'YA_RESERVADO' } : { estado: 'NO_PUEDE_RESERVAR', motivo };
  }
  return esExterno
    ? { estado: 'PUEDE_RESERVAR', tipo: 'EXTERNA', disponibles: libresExternos }
    : { estado: 'PUEDE_RESERVAR', tipo: 'INTERNA', disponibles: libresInternos };
}

/** Reduce el resultado real a lo que se compara: estado, motivo y, si puede reservar, tipo y disponibles. */
function normalizar(e: Elegibilidad): Resultado {
  if (e.estado === 'PUEDE_RESERVAR') return { estado: e.estado, tipo: e.tipo, disponibles: e.disponibles };
  if (e.estado === 'YA_RESERVADO') return { estado: e.estado };
  return { estado: e.estado, motivo: e.motivo };
}

function evaluar(c: Caso): Elegibilidad {
  return evaluarElegibilidad(c.cuenta, c.evento, c.cupos, c.yaReservado, c.ahora);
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

function etiquetaResultado(r: Resultado): string {
  if (r.estado === 'NO_PUEDE_RESERVAR') return r.motivo;
  return r.estado;
}

describe('Feature: pasate-mvp, Property 10: El motivo devuelto es el primero que aplica', () => {
  it('R8.2 R8.3 R8.4 R8.5 R8.6 R8.7 R8.8 R8.9 evaluarElegibilidad coincide con el modelo de referencia', async () => {
    // **Validates: Requirements 8.2, 8.3, 8.4, 8.5, 8.6, 8.7, 8.8, 8.9**
    // En fast-check 5, `assert` devuelve una promesa: sin `await` un fallo no haría fallar la prueba.
    await fc.assert(
      fc.property(arbCaso, (caso) => {
        expect(normalizar(evaluar(caso))).toEqual(modeloReferencia(caso));
      }),
      { numRuns: 200 },
    );
  });

  it('R8.9 los generadores producen los 8 resultados posibles', async () => {
    const conteo = new Map<string, number>();
    // En fast-check 5, `sample` devuelve una promesa.
    for (const caso of await fc.sample(arbCaso, { numRuns: 2000, seed: 20261222 })) {
      const etiqueta = etiquetaResultado(modeloReferencia(caso));
      conteo.set(etiqueta, (conteo.get(etiqueta) ?? 0) + 1);
    }
    for (const etiqueta of RESULTADOS_ESPERADOS) {
      expect(conteo.get(etiqueta) ?? 0, `sin muestras de ${etiqueta}`).toBeGreaterThanOrEqual(10);
    }
  });
});
