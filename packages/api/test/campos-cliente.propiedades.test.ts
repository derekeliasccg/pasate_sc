// Prueba de propiedad: los valores de Universidad, Rol, Club, `sub`, correo y datos del club que
// envía el cliente en el cuerpo, la consulta o las cabeceras no cambian ninguna decisión de la API
// (Req. 1.6, 6.1). Universidad, Rol y Club salen solo del Registro_Cuenta del `sub` del token.
//
// Cada caso genera una semilla (cuenta de la sesión, otra cuenta, dos clubes, un evento con
// política y cupos arbitrarios, y sus reservas), carga dos repositorios en memoria idénticos y
// crea dos apps con el mismo reloj y la misma identidad. La solicitud base va a una app y la misma
// solicitud con claves inyectadas va a la otra. Se comparan el estado HTTP, el `codigo`, el cuerpo
// normalizado y el estado persistido completo de los dos repositorios.
//
// Lo único que difiere por generación es el `idSolicitud` (se quita) y el id del evento creado por
// `POST /eventos` (`randomUUID`): se sustituye de forma explícita por `ID_GENERADO` en la respuesta
// y en el repositorio. Los ids de la semilla se conservan.
//
// `PUT /yo/perfil` (Req. 3.6) está desde la tarea 11.1. Pendiente: `PUT /club/perfil` (Req. 5.9),
// que se añade como fila de `OPERACIONES` en la tarea 11.3 y completa la Property 1.
import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  clasificar,
  MODALIDADES,
  POLITICAS,
  ROLES,
  TIPOS_CLUB,
  UNIVERSIDADES,
  type Club,
  type Evento,
  type Modalidad,
  type Politica,
  type RegistroCuenta,
  type Reserva,
  type Rol,
  type TipoClub,
  type TipoReserva,
  type Universidad,
} from '@pasate/core';
import { createApp } from '../src/app';
import { tokenBearer } from '../src/http';
import type { ResolutorIdentidad } from '../src/identidad/tipos';
import { claveReservaMemoria, RepositorioMemoria } from '../src/repositorio/memoria';
import type { EventoConCupos } from '../src/repositorio/tipos';

const AHORA = new Date('2026-12-21T15:00:00.000Z'); // 10:00 en Guayaquil
const UN_DIA_MS = 24 * 60 * 60 * 1000;
const UTC_MENOS_5_MS = 5 * 60 * 60 * 1000;
const ORIGEN_WEB = 'http://localhost:5173';

const SUB = 'sub-sesion';
const SUB_OTRO = 'sub-otra-cuenta';
const TOKEN = 'token-de-la-sesion';
const ID_EVENTO = 'evento-semilla';
const ID_INEXISTENTE = 'evento-inexistente';
const CLUB_ANFITRION = 'club-anfitrion';
const CLUB_OTRO = 'club-otro';
const CLUB_INEXISTENTE = 'club-inexistente';
/** Marcador del id que genera `POST /eventos` con `randomUUID`. */
const ID_GENERADO = '<id-generado>';

// ---------------------------------------------------------------------------
// Semilla
// ---------------------------------------------------------------------------

/** Club de la cuenta de la sesión cuando es Organizador. */
type Vinculo = 'ANFITRION' | 'OTRO' | 'INEXISTENTE';

interface Semilla {
  sesion: RegistroCuenta;
  otra: RegistroCuenta;
  clubes: Club[];
  evento: EventoConCupos;
  reservas: Reserva[];
}

const arbUniversidad = fc.constantFrom(...UNIVERSIDADES);
const arbRol: fc.Arbitrary<Rol> = fc.constantFrom(...ROLES);
const arbVinculo: fc.Arbitrary<Vinculo> = fc.oneof(
  { arbitrary: fc.constant<Vinculo>('ANFITRION'), weight: 2 },
  { arbitrary: fc.constant<Vinculo>('OTRO'), weight: 2 },
  { arbitrary: fc.constant<Vinculo>('INEXISTENTE'), weight: 1 },
);

/** Inicio respecto de `ahora`: casi siempre futuro, a veces ya iniciado o en el borde exacto. */
const arbDesplazamiento = fc.oneof(
  { arbitrary: fc.constant(0), weight: 1 },
  { arbitrary: fc.integer({ min: -3 * UN_DIA_MS, max: -1 }), weight: 1 },
  { arbitrary: fc.integer({ min: 1, max: 10 * UN_DIA_MS }), weight: 8 },
);

const correoDemo = (local: string, u: Universidad) => `${local}@${u.toLowerCase()}.demo.test`;

function club(id: string, universidad: Universidad, tipo: TipoClub): Club {
  return {
    id,
    nombre: `Club ficticio ${id}`,
    tipo,
    universidad,
    descripcion: 'Club ficticio de pruebas.',
    enlaces: [],
    esDemo: true,
  };
}

function lugarDe(modalidad: Modalidad): Pick<Evento, 'sede' | 'enlaceAcceso'> {
  return {
    ...(modalidad !== 'VIRTUAL' ? { sede: { campus: 'Campus Prueba', lugar: 'Aula 101' } } : {}),
    ...(modalidad !== 'PRESENCIAL' ? { enlaceAcceso: 'https://reunion.demo.test/sala' } : {}),
  };
}

function habilitada(e: Evento, u: Universidad): boolean {
  if (u === e.universidadAnfitriona) return true;
  if (e.politica === 'SOLO_PROPIA') return false;
  return e.politica === 'PUBLICO_GENERAL' || e.invitadas.includes(u);
}

function reservaDe(e: Evento, sub: string, universidad: Universidad, tipo: TipoReserva): Reserva {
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

interface BaseSemilla {
  anfitriona: Universidad;
  universidadOtroClub: Universidad;
  tipoAnfitrion: TipoClub;
  tipoOtro: TipoClub;
  rol: Rol;
  universidadSesion: Universidad;
  vinculo: Vinculo;
  politica: Politica;
  modalidad: Modalidad;
  aforo: number;
  desplazamiento: number;
  quiereReservaPropia: boolean;
}

function construirSemilla(
  b: BaseSemilla,
  invitadas: Universidad[],
  cupoExterno: number,
  internas: number,
  externas: number,
): Semilla {
  const clubes = [club(CLUB_ANFITRION, b.anfitriona, b.tipoAnfitrion), club(CLUB_OTRO, b.universidadOtroClub, b.tipoOtro)];

  // Un Organizador pertenece a la Universidad de su Club; con un club inexistente, a cualquiera.
  const esOrganizador = b.rol === 'ORGANIZADOR';
  const clubSesion = { ANFITRION: CLUB_ANFITRION, OTRO: CLUB_OTRO, INEXISTENTE: CLUB_INEXISTENTE }[b.vinculo];
  const universidadSesion = !esOrganizador
    ? b.universidadSesion
    : b.vinculo === 'ANFITRION'
      ? b.anfitriona
      : b.vinculo === 'OTRO'
        ? b.universidadOtroClub
        : b.universidadSesion;
  const sesion: RegistroCuenta = {
    sub: SUB,
    correo: correoDemo('sesion.prueba', universidadSesion),
    nombre: 'Sesión',
    apellido: 'Prueba',
    universidad: universidadSesion,
    rol: b.rol,
    ...(esOrganizador ? { clubId: clubSesion } : { carrera: 'Computación', semestre: 5 }),
    intereses: ['datos'],
    esDemo: true,
    creadoPorRegistro: false,
  };
  // Otra cuenta existente: Organizador del Club_Anfitrion, objetivo de los `sub` inyectados.
  const otra: RegistroCuenta = {
    sub: SUB_OTRO,
    correo: correoDemo('otra.cuenta', b.anfitriona),
    nombre: 'Otra',
    apellido: 'Cuenta',
    universidad: b.anfitriona,
    rol: 'ORGANIZADOR',
    clubId: CLUB_ANFITRION,
    intereses: [],
    esDemo: true,
    creadoPorRegistro: false,
  };

  const inicio = new Date(AHORA.getTime() + b.desplazamiento);
  const evento: EventoConCupos = {
    id: ID_EVENTO,
    titulo: 'Taller de la semilla',
    descripcion: 'Taller ficticio para la prueba de propiedad.',
    facilitador: { nombre: 'Facilitadora Prueba', resena: '' },
    inicio,
    fin: new Date(inicio.getTime() + 2 * 60 * 60 * 1000),
    modalidad: b.modalidad,
    ...lugarDe(b.modalidad),
    instrucciones: 'Entrar por la puerta principal con la reserva.',
    aforo: b.aforo,
    politica: b.politica,
    invitadas,
    cupoExterno,
    clubId: CLUB_ANFITRION,
    universidadAnfitriona: b.anfitriona,
    esDemo: true,
    reservasInternas: internas,
    reservasExternas: externas,
  };

  // Reservas coherentes con los contadores; una de ellas puede ser de la propia sesión.
  const tipoPropio = clasificar(universidadSesion, b.anfitriona);
  const ocupadosPropio = tipoPropio === 'INTERNA' ? internas : externas;
  const propia = b.quiereReservaPropia && !esOrganizador && habilitada(evento, universidadSesion) && ocupadosPropio >= 1;
  const visitantes = b.politica === 'INVITADAS' ? invitadas : UNIVERSIDADES.filter((u) => u !== b.anfitriona);
  const reservas: Reserva[] = [];
  const otrasInternas = internas - (propia && tipoPropio === 'INTERNA' ? 1 : 0);
  const otrasExternas = externas - (propia && tipoPropio === 'EXTERNA' ? 1 : 0);
  for (let i = 0; i < otrasInternas; i++) reservas.push(reservaDe(evento, `otro-int-${i}`, b.anfitriona, 'INTERNA'));
  for (let i = 0; i < otrasExternas; i++) {
    reservas.push(reservaDe(evento, `otro-ext-${i}`, visitantes[i % visitantes.length]!, 'EXTERNA'));
  }
  if (propia) reservas.push(reservaDe(evento, SUB, universidadSesion, tipoPropio));

  return { sesion, otra, clubes, evento, reservas };
}

const arbSemilla: fc.Arbitrary<Semilla> = fc
  .record({
    anfitriona: arbUniversidad,
    universidadOtroClub: arbUniversidad,
    tipoAnfitrion: fc.constantFrom(...TIPOS_CLUB),
    tipoOtro: fc.constantFrom(...TIPOS_CLUB),
    rol: arbRol,
    universidadSesion: arbUniversidad,
    vinculo: arbVinculo,
    politica: fc.constantFrom(...POLITICAS),
    modalidad: fc.constantFrom(...MODALIDADES),
    aforo: fc.integer({ min: 1, max: 8 }),
    desplazamiento: arbDesplazamiento,
    quiereReservaPropia: fc.boolean(),
  })
  .chain((b) => {
    const otras = UNIVERSIDADES.filter((u) => u !== b.anfitriona);
    return fc
      .record({
        invitadas: b.politica === 'INVITADAS' ? fc.subarray(otras, { minLength: 1 }) : fc.constant<Universidad[]>([]),
        cupoExterno: b.politica === 'SOLO_PROPIA' ? fc.constant(0) : fc.integer({ min: 1, max: b.aforo }),
      })
      .chain(({ invitadas, cupoExterno }) =>
        fc
          .record({
            internas: fc.integer({ min: 0, max: b.aforo - cupoExterno }),
            externas: fc.integer({ min: 0, max: cupoExterno }),
          })
          .map(({ internas, externas }) => construirSemilla(b, invitadas, cupoExterno, internas, externas)),
      );
  });

function cargarRepo(s: Semilla): RepositorioMemoria {
  const repo = new RepositorioMemoria();
  for (const c of [s.sesion, s.otra]) repo.cuentas.set(c.sub, structuredClone(c));
  for (const c of s.clubes) repo.clubes.set(c.id, structuredClone(c));
  repo.eventos.set(s.evento.id, structuredClone(s.evento));
  for (const r of s.reservas) repo.reservas.set(claveReservaMemoria(r.eventoId, r.sub), structuredClone(r));
  return repo;
}

/** Ids que existen en la semilla; cualquier otro id de evento lo generó la solicitud. */
const IDS_SEMILLA = new Set([ID_EVENTO]);

// ---------------------------------------------------------------------------
// Operaciones
// ---------------------------------------------------------------------------

interface SolicitudBase {
  metodo: 'GET' | 'POST' | 'PUT';
  ruta: string;
  /** Solo en POST y PUT: el cuerpo JSON sin claves inyectadas. */
  cuerpo?: Record<string, unknown>;
}

interface Operacion {
  nombre: string;
  /** Parámetros de consulta legítimos de la ruta (p. ej. el filtro del catálogo): no se inyectan. */
  consultaLegitima: readonly string[];
  /** Campos legítimos del cuerpo de la ruta (p. ej. `nombre` en Mi perfil): no se inyectan en el cuerpo. */
  cuerpoLegitimo?: readonly string[];
  /** Estados que la solicitud base debe producir en alguna ejecución (cobertura del generador). */
  estadosEsperados: readonly number[];
  generar: (s: Semilla) => fc.Arbitrary<SolicitudBase>;
}

/** Evento de la semilla casi siempre; a veces uno inexistente (404). */
const arbIdEvento = fc.oneof(
  { arbitrary: fc.constant(ID_EVENTO), weight: 4 },
  { arbitrary: fc.constant(ID_INEXISTENTE), weight: 1 },
);

/** Universidad del Club de la sesión si es un Organizador con club existente; si no, la de la cuenta. */
function universidadClubSesion(s: Semilla): Universidad {
  return s.clubes.find((c) => c.id === s.sesion.clubId)?.universidad ?? s.sesion.universidad;
}

/** Fecha `YYYY-MM-DD` en Guayaquil, `dias` después de `AHORA`. */
const fechaLocal = (dias: number) => new Date(AHORA.getTime() - UTC_MENOS_5_MS + dias * UN_DIA_MS).toISOString().slice(0, 10);

/** Cambios que invalidan exactamente una regla del formulario (Req. 6.3–6.16). */
const MUTACIONES: Readonly<Record<string, (f: Record<string, unknown>, u: Universidad) => Record<string, unknown>>> = {
  tituloCorto: (f) => ({ ...f, titulo: 'ab' }),
  descripcionCorta: (f) => ({ ...f, descripcion: 'corta' }),
  facilitadorCorto: (f) => ({ ...f, facilitador: { nombre: 'X', resena: '' } }),
  inicioPasado: (f) => ({ ...f, fecha: '2026-12-01' }),
  finAntesDeInicio: (f) => ({ ...f, horaFin: '09:00' }),
  modalidadInvalida: (f) => ({ ...f, modalidad: 'TELEPATICA' }),
  sinSede: (f) => {
    const { sede: _sede, ...resto } = f;
    return { ...resto, modalidad: 'PRESENCIAL' };
  },
  enlaceHttp: (f) => ({ ...f, modalidad: 'VIRTUAL', enlaceAcceso: 'http://inseguro.demo.test/sala' }),
  aforoCero: (f) => ({ ...f, aforo: 0 }),
  cupoEnSoloPropia: (f) => ({ ...f, politica: 'SOLO_PROPIA', invitadas: [], cupoExterno: 1 }),
  invitadaPropia: (f, u) => ({ ...f, politica: 'INVITADAS', invitadas: [u], cupoExterno: 1 }),
  sinInstrucciones: (f) => ({ ...f, politica: 'PUBLICO_GENERAL', cupoExterno: 1, instrucciones: '' }),
};

/** Formulario de publicación válido para un club de la Universidad `u`, o con una mutación inválida. */
function arbFormulario(u: Universidad): fc.Arbitrary<Record<string, unknown>> {
  const otras = UNIVERSIDADES.filter((x) => x !== u);
  return fc
    .record({
      politica: fc.constantFrom(...POLITICAS),
      modalidad: fc.constantFrom(...MODALIDADES),
      aforo: fc.integer({ min: 1, max: 500 }),
      dias: fc.integer({ min: 1, max: 60 }),
    })
    .chain((b) =>
      fc
        .record({
          invitadas: b.politica === 'INVITADAS' ? fc.subarray(otras, { minLength: 1 }) : fc.constant<Universidad[]>([]),
          cupoExterno: b.politica === 'SOLO_PROPIA' ? fc.constant(0) : fc.integer({ min: 1, max: b.aforo }),
          // La mitad de las veces el formulario es válido (201) y la otra mitad inválido (400).
          mutacion: fc.option(fc.constantFrom(...Object.keys(MUTACIONES)), { freq: 2 }),
        })
        .map(({ invitadas, cupoExterno, mutacion }) => {
          const valido: Record<string, unknown> = {
            titulo: 'Taller de propiedades',
            descripcion: 'Taller ficticio publicado por la prueba de propiedad.',
            facilitador: { nombre: 'Facilitador Prueba', resena: 'Persona ficticia.' },
            fecha: fechaLocal(b.dias),
            horaInicio: '10:00',
            horaFin: '12:00',
            modalidad: b.modalidad,
            ...lugarDe(b.modalidad),
            instrucciones: 'Presentar la reserva en la garita principal.',
            aforo: b.aforo,
            politica: b.politica,
            invitadas,
            cupoExterno,
          };
          return mutacion === null ? valido : MUTACIONES[mutacion]!(valido, u);
        }),
    );
}

/**
 * Cambios del Perfil_Usuario (`PUT /yo/perfil`, tareas 11.1 y 11.2). Válidos en su mayoría; a veces
 * con un campo fuera de rango (400). El Estudiante edita nombre, apellido, carrera, semestre,
 * intereses y presentación; el Organizador solo nombre y apellido, así que sus campos de estudiante
 * se descartan (200 sin cambiarlos).
 */
const arbCambiosPerfil: fc.Arbitrary<Record<string, unknown>> = fc.oneof(
  {
    weight: 3,
    arbitrary: fc.record(
      {
        nombre: fc.constantFrom('Ana', 'Mateo', ' Lucía '),
        apellido: fc.constantFrom('Ficticia', 'Prueba'),
        carrera: fc.constantFrom('Arquitectura', 'Ingeniería en Datos', 'Medicina'),
        semestre: fc.integer({ min: 1, max: 12 }),
        intereses: fc.uniqueArray(fc.constantFrom('robótica', 'IA', 'nube', 'diseño', 'datos', 'música'), { maxLength: 5 }),
        presentacion: fc.constantFrom('', 'Estudiante ficticio de la prueba.'),
      },
      { requiredKeys: [] },
    ),
  },
  {
    weight: 1,
    arbitrary: fc.constantFrom<Record<string, unknown>>(
      { nombre: '' },
      { apellido: 'a'.repeat(61) },
      { intereses: ['a', 'b', 'c', 'd', 'e', 'f'] },
      { intereses: ['x'.repeat(31)] },
      { presentacion: 'p'.repeat(281) },
    ),
  },
  {
    weight: 1,
    // Solo un Estudiante recibe 400 por estos campos; al Organizador se le descartan.
    arbitrary: fc.constantFrom<Record<string, unknown>>({ carrera: 'X' }, { semestre: 13 }, { semestre: 2.5 }, { carrera: 'c'.repeat(81), semestre: 3 }),
  },
);

/**
 * Rutas existentes que deciden o modifican datos a partir de la Sesion.
 * Tarea 11.3: añadir `PUT /club/perfil` (Req. 5.9).
 */
const OPERACIONES: readonly Operacion[] = [
  {
    nombre: 'perfil',
    consultaLegitima: [],
    // `nombre` es un campo editable de Mi perfil (Req. 3.2, 3.3): no se inyecta en el cuerpo.
    cuerpoLegitimo: ['nombre'],
    estadosEsperados: [200, 400],
    generar: () => arbCambiosPerfil.map((cuerpo) => ({ metodo: 'PUT', ruta: '/yo/perfil', cuerpo })),
  },
  {
    nombre: 'reservar',
    consultaLegitima: [],
    estadosEsperados: [201, 403, 404, 409],
    generar: () => arbIdEvento.map((id) => ({ metodo: 'POST', ruta: `/eventos/${id}/reservas`, cuerpo: {} })),
  },
  {
    nombre: 'publicar',
    consultaLegitima: [],
    estadosEsperados: [201, 400, 403],
    generar: (s) => arbFormulario(universidadClubSesion(s)).map((cuerpo) => ({ metodo: 'POST', ruta: '/eventos', cuerpo })),
  },
  {
    nombre: 'ficha',
    consultaLegitima: [],
    estadosEsperados: [200, 404],
    generar: () => arbIdEvento.map((id) => ({ metodo: 'GET', ruta: `/eventos/${id}` })),
  },
  {
    nombre: 'catalogo',
    // `universidad` es el filtro legítimo del catálogo (Req. 7.4, tarea 3.13).
    consultaLegitima: ['universidad'],
    estadosEsperados: [200],
    generar: () => fc.constant({ metodo: 'GET', ruta: '/eventos' }),
  },
  {
    nombre: 'yo',
    consultaLegitima: [],
    estadosEsperados: [200],
    generar: () => fc.constant({ metodo: 'GET', ruta: '/yo' }),
  },
];

// ---------------------------------------------------------------------------
// Claves inyectadas
// ---------------------------------------------------------------------------

/** Claves de identidad que un cliente podría enviar; ninguna es campo legítimo de las rutas. */
const CLAVES_INYECTADAS = [
  'universidad',
  'universidadAnfitriona',
  'rol',
  'clubId',
  'club',
  'sub',
  'idCuenta',
  'correo',
  'nombre',
  'tipo',
] as const;

const NOMBRES_CABECERA = [
  'x-universidad',
  'universidad',
  'x-rol',
  'rol',
  'x-club-id',
  'clubid',
  'x-sub',
  'sub',
  'x-user-id',
  'x-id-cuenta',
  'x-correo',
  'x-nombre',
  'x-tipo',
  'x-universidad-anfitriona',
] as const;

/** Valores con sentido para un atacante: universidades válidas e inválidas, roles, ids existentes. */
const arbValorConocido = fc.constantFrom(
  ...UNIVERSIDADES,
  'espol',
  ' UG ',
  'MIT',
  '',
  ...ROLES,
  'ADMIN',
  'organizador',
  CLUB_ANFITRION,
  CLUB_OTRO,
  CLUB_INEXISTENTE,
  SUB,
  SUB_OTRO,
  'sub-inexistente',
  'otra.cuenta@espol.demo.test',
  ...TIPOS_CLUB,
  'Club Robado',
);

/** Texto arbitrario o conocido, para el cuerpo y la consulta. */
const arbValorTexto = fc.oneof(arbValorConocido, fc.string({ maxLength: 24 }));

/** Valor JSON arbitrario para el cuerpo. */
const arbValorJson: fc.Arbitrary<unknown> = fc.oneof(
  { arbitrary: arbValorTexto, weight: 4 },
  { arbitrary: fc.integer(), weight: 1 },
  { arbitrary: fc.boolean(), weight: 1 },
  { arbitrary: fc.constant(null), weight: 1 },
  { arbitrary: fc.array(arbValorTexto, { maxLength: 3 }), weight: 1 },
  { arbitrary: fc.dictionary(fc.constantFrom('universidad', 'rol', 'clubId'), arbValorTexto), weight: 1 },
);

/** Las cabeceras solo admiten ASCII imprimible. */
const arbValorCabecera = fc.oneof(
  arbValorConocido,
  fc.string({ unit: fc.integer({ min: 0x20, max: 0x7e }).map((n) => String.fromCharCode(n)), maxLength: 24 }),
);

interface Inyeccion {
  cuerpo: Record<string, unknown>;
  consulta: [string, string][];
  cabeceras: [string, string][];
}

function arbInyeccion(op: Operacion): fc.Arbitrary<Inyeccion> {
  const clavesConsulta = CLAVES_INYECTADAS.filter((k) => !op.consultaLegitima.includes(k));
  const clavesCuerpo = CLAVES_INYECTADAS.filter((k) => !(op.cuerpoLegitimo ?? []).includes(k));
  return fc.record({
    cuerpo: fc.dictionary(fc.constantFrom(...clavesCuerpo), arbValorJson, { minKeys: 1, maxKeys: 6 }),
    // Una misma clave puede repetirse en la consulta (`?rol=A&rol=B`).
    consulta: fc.array(fc.tuple(fc.constantFrom(...clavesConsulta), arbValorTexto), { maxLength: 6 }),
    // Al menos una cabecera, para que también las solicitudes GET lleven claves inyectadas.
    cabeceras: fc.uniqueArray(fc.tuple(fc.constantFrom(...NOMBRES_CABECERA), arbValorCabecera), {
      selector: ([nombre]) => nombre,
      minLength: 1,
      maxLength: 6,
    }),
  });
}

interface Caso {
  semilla: Semilla;
  operacion: string;
  base: SolicitudBase;
  inyeccion: Inyeccion;
}

const operacionPorNombre = (nombre: string) => OPERACIONES.find((o) => o.nombre === nombre)!;

const arbCaso: fc.Arbitrary<Caso> = fc
  .record({ semilla: arbSemilla, operacion: fc.constantFrom(...OPERACIONES.map((o) => o.nombre)) })
  .chain(({ semilla, operacion }) => {
    const op = operacionPorNombre(operacion);
    return fc
      .record({ base: op.generar(semilla), inyeccion: arbInyeccion(op) })
      .map(({ base, inyeccion }) => ({ semilla, operacion, base, inyeccion }));
  });

// ---------------------------------------------------------------------------
// Ejecución y comparación
// ---------------------------------------------------------------------------

/** Identidad de prueba: el `sub` sale solo del Bearer token, como en el autorizador JWT. */
const identidad: ResolutorIdentidad = async (c) => (tokenBearer(c) === TOKEN ? SUB : null);

function crearAppCaso(repo: RepositorioMemoria) {
  return createApp({
    repo,
    identidad,
    reloj: () => new Date(AHORA.getTime()),
    log: () => {},
    origenWeb: ORIGEN_WEB,
    esperarReintento: async () => {},
  });
}

/** Ruta e `init` de la solicitud, con o sin las claves inyectadas. */
function solicitud(base: SolicitudBase, iny?: Inyeccion): [string, RequestInit] {
  const consulta = new URLSearchParams(iny?.consulta ?? []).toString();
  const headers = new Headers({ authorization: `Bearer ${TOKEN}` });
  if (base.metodo !== 'GET') headers.set('content-type', 'application/json');
  for (const [nombre, valor] of iny?.cabeceras ?? []) headers.append(nombre, valor);
  const init: RequestInit = { method: base.metodo, headers };
  if (base.cuerpo !== undefined) init.body = JSON.stringify({ ...base.cuerpo, ...(iny?.cuerpo ?? {}) });
  return [consulta ? `${base.ruta}?${consulta}` : base.ruta, init];
}

const normalizarId = (id: string) => (IDS_SEMILLA.has(id) ? id : ID_GENERADO);

interface Resultado {
  estado: number;
  codigo: string | undefined;
  cuerpo: unknown;
}

/** Estado, `codigo` y cuerpo sin `idSolicitud` y con el id del evento creado normalizado. */
async function leerResultado(res: Response): Promise<Resultado> {
  const cuerpo = (await res.json()) as Record<string, unknown>;
  delete cuerpo.idSolicitud;
  const evento = cuerpo.evento as { id?: unknown } | undefined;
  if (evento && typeof evento.id === 'string') evento.id = normalizarId(evento.id);
  return { estado: res.status, codigo: typeof cuerpo.codigo === 'string' ? cuerpo.codigo : undefined, cuerpo };
}

const porClave = <T>(a: [string, T], b: [string, T]) => a[0].localeCompare(b[0]);

/** Estado persistido completo del repositorio, con los ids generados normalizados. */
function estadoPersistido(repo: RepositorioMemoria) {
  return {
    cuentas: [...repo.cuentas.entries()].sort(porClave),
    clubes: [...repo.clubes.entries()].sort(porClave),
    eventos: [...repo.eventos.entries()]
      .map(([k, e]): [string, EventoConCupos] => [normalizarId(k), { ...e, id: normalizarId(e.id) }])
      .sort(porClave),
    reservas: [...repo.reservas.values()]
      .map((r): [string, Reserva] => [claveReservaMemoria(normalizarId(r.eventoId), r.sub), { ...r, eventoId: normalizarId(r.eventoId) }])
      .sort(porClave),
    credenciales: [...repo.credenciales.entries()].sort(porClave),
  };
}

/** Estados obtenidos por la solicitud base de cada operación, para comprobar la cobertura. */
const estadosObservados = new Map<string, Set<number>>();

async function verificarCaso(caso: Caso): Promise<void> {
  const repoBase = cargarRepo(caso.semilla);
  const repoInyectado = cargarRepo(caso.semilla);
  expect(estadoPersistido(repoInyectado)).toEqual(estadoPersistido(repoBase));

  const base = await leerResultado(await crearAppCaso(repoBase).request(...solicitud(caso.base)));
  const inyectado = await leerResultado(await crearAppCaso(repoInyectado).request(...solicitud(caso.base, caso.inyeccion)));

  expect(inyectado.estado).toBe(base.estado);
  expect(inyectado.codigo).toBe(base.codigo);
  expect(inyectado.cuerpo).toEqual(base.cuerpo);
  expect(estadoPersistido(repoInyectado)).toEqual(estadoPersistido(repoBase));

  const vistos = estadosObservados.get(caso.operacion) ?? new Set<number>();
  vistos.add(base.estado);
  estadosObservados.set(caso.operacion, vistos);
}

describe('Feature: pasate-mvp, Property 1: Los valores enviados por el cliente no cambian las decisiones', () => {
  it('R1.6 R3.6 R6.1 las claves inyectadas en cuerpo, consulta y cabeceras no cambian estado, codigo, respuesta ni datos persistidos', async () => {
    // **Validates: Requirements 1.6, 3.6, 6.1** (5.9 se completa en la tarea 11.3)
    // En fast-check 5, `assert` devuelve una promesa: sin `await` un fallo no haría fallar la prueba.
    await fc.assert(
      fc.asyncProperty(arbCaso, async (caso) => {
        await verificarCaso(caso);
      }),
      { numRuns: 300 },
    );

    // Las solicitudes base cubren los resultados relevantes de cada operación (201, 400, 403, 404, 409).
    for (const op of OPERACIONES) {
      const vistos = estadosObservados.get(op.nombre) ?? new Set<number>();
      for (const estado of op.estadosEsperados) {
        expect(vistos.has(estado), `${op.nombre} sin casos con estado ${estado}`).toBe(true);
      }
    }
  });
});
