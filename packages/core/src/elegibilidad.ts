// Elegibilidad y precedencia de Motivos_Restriccion (Req. 8.1–8.10, 8.14).
// Función pura: el momento actual llega como parámetro; nunca se lee el reloj del sistema.
import { capacidadDeBolsa } from './capacidad';
import {
  MOTIVOS,
  UNIVERSIDADES,
  type CuentaAutorizada,
  type Elegibilidad,
  type EstadoCupos,
  type Evento,
  type Motivo,
  type TipoReserva,
  type Universidad,
} from './tipos';

/** Datos del Evento que intervienen en la elegibilidad y en los textos de los motivos. */
export type EventoElegible = Pick<
  Evento,
  'inicio' | 'politica' | 'invitadas' | 'universidadAnfitriona' | 'aforo' | 'cupoExterno'
>;

/** Orden de precedencia de los Motivos_Restriccion: se devuelve el primero que aplica (Req. 8.9). */
export const ORDEN_MOTIVOS: readonly Motivo[] = MOTIVOS;

/** Estado HTTP con que la Pasate_API rechaza una Reserva por cada motivo (Req. 8.10). */
export const ESTADO_HTTP_MOTIVO: Readonly<Record<Motivo, 403 | 409>> = {
  NO_ES_ESTUDIANTE: 403,
  EVENTO_INICIADO: 409,
  SOLO_UNIVERSIDAD_ANFITRIONA: 403,
  UNIVERSIDAD_NO_INVITADA: 403,
  YA_RESERVADO: 409,
  CUPOS_INTERNOS_AGOTADOS: 409,
  CUPOS_EXTERNOS_AGOTADOS: 409,
};

/** "ESPOL", "ESPOL y UG", "ESPOL, UG y UCSG". */
function enumerar(universidades: readonly Universidad[]): string {
  if (universidades.length <= 1) return universidades.join('');
  return `${universidades.slice(0, -1).join(', ')} y ${universidades[universidades.length - 1]}`;
}

/** Universidades admitidas en un Evento Invitadas: la anfitriona primero y luego las invitadas, sin repetir. */
function admitidas(e: EventoElegible): Universidad[] {
  const invitadas = UNIVERSIDADES.filter((u) => u !== e.universidadAnfitriona && e.invitadas.includes(u));
  return [e.universidadAnfitriona, ...invitadas];
}

/** Texto en español de cada Motivo_Restriccion, con los datos del Evento cuando aportan claridad. */
export const TEXTO_MOTIVO: Readonly<Record<Motivo, (e: EventoElegible) => string>> = {
  NO_ES_ESTUDIANTE: () => 'Solo los estudiantes pueden reservar.',
  EVENTO_INICIADO: () => 'El evento ya comenzó; no admite reservas.',
  SOLO_UNIVERSIDAD_ANFITRIONA: (e) => `Solo para estudiantes de ${e.universidadAnfitriona}.`,
  UNIVERSIDAD_NO_INVITADA: (e) => `Este evento admite estudiantes de ${enumerar(admitidas(e))}.`,
  YA_RESERVADO: () => 'Ya tienes una reserva en este evento.',
  CUPOS_INTERNOS_AGOTADOS: (e) => `No quedan cupos para estudiantes de ${e.universidadAnfitriona}.`,
  CUPOS_EXTERNOS_AGOTADOS: () => 'No quedan cupos para estudiantes de otras universidades.',
};

/** Reserva_Interna si la Universidad del estudiante es la Universidad_Anfitriona; Reserva_Externa si no (Req. 8.1). */
export function clasificar(universidadEstudiante: Universidad, anfitriona: Universidad): TipoReserva {
  return universidadEstudiante === anfitriona ? 'INTERNA' : 'EXTERNA';
}

/**
 * Estado_Elegibilidad de una cuenta para un Evento en el instante `ahora` (Req. 8.2–8.9, 8.14).
 * Evalúa los motivos en el orden de `ORDEN_MOTIVOS` y devuelve el primero que aplica.
 * `disponibles` es lo que queda en la bolsa del estudiante (nunca negativo); `null` si no es estudiante.
 */
export function evaluarElegibilidad(
  cuenta: CuentaAutorizada,
  evento: EventoElegible,
  cupos: EstadoCupos,
  yaReservado: boolean,
  ahora: Date,
): Elegibilidad {
  const tipo = clasificar(cuenta.universidad, evento.universidadAnfitriona);
  const ocupados = tipo === 'INTERNA' ? cupos.reservasInternas : cupos.reservasExternas;
  const disponibles = Math.max(0, capacidadDeBolsa(evento, tipo) - ocupados);
  const no = (motivo: Motivo): Elegibilidad => ({
    estado: 'NO_PUEDE_RESERVAR',
    motivo,
    texto: TEXTO_MOTIVO[motivo](evento),
    disponibles: cuenta.rol === 'ESTUDIANTE' ? disponibles : null,
  });

  if (cuenta.rol !== 'ESTUDIANTE') return no('NO_ES_ESTUDIANTE');
  if (evento.inicio.getTime() <= ahora.getTime()) return no('EVENTO_INICIADO');
  if (tipo === 'EXTERNA' && evento.politica === 'SOLO_PROPIA') return no('SOLO_UNIVERSIDAD_ANFITRIONA');
  if (tipo === 'EXTERNA' && evento.politica === 'INVITADAS' && !evento.invitadas.includes(cuenta.universidad)) {
    return no('UNIVERSIDAD_NO_INVITADA');
  }
  if (yaReservado) return { estado: 'YA_RESERVADO' };
  if (disponibles <= 0) return no(tipo === 'INTERNA' ? 'CUPOS_INTERNOS_AGOTADOS' : 'CUPOS_EXTERNOS_AGOTADOS');
  return { estado: 'PUEDE_RESERVAR', tipo, disponibles };
}
