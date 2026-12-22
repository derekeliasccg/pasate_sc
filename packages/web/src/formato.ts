// Textos de presentación. Las fechas se muestran siempre en Zona_Horaria_Guayaquil con las
// funciones de `@pasate/core` (Req. 15.4).
import {
  formatearFechaHora,
  partesLocales,
  type Modalidad,
  type Politica,
  type TipoReserva,
  type Universidad,
} from '@pasate/core';
import type { EventoApi, SedeApi } from './api/tipos';

export const TEXTO_MODALIDAD: Readonly<Record<Modalidad, string>> = {
  PRESENCIAL: 'Presencial',
  VIRTUAL: 'Virtual',
  HIBRIDA: 'Híbrida',
};

export const TEXTO_TIPO_RESERVA: Readonly<Record<TipoReserva, string>> = {
  INTERNA: 'Interna',
  EXTERNA: 'Externa',
};

export const TEXTO_POLITICA_CORTO: Readonly<Record<Politica, string>> = {
  SOLO_PROPIA: 'Solo la universidad anfitriona',
  INVITADAS: 'Universidades invitadas',
  PUBLICO_GENERAL: 'Público general',
};

function lista(universidades: readonly Universidad[]): string {
  if (universidades.length <= 1) return universidades.join('');
  return `${universidades.slice(0, -1).join(', ')} y ${universidades[universidades.length - 1]}`;
}

/** Sede como `Campus · Lugar`, sin separadores sobrantes si falta una parte. */
export const textoSede = (s: SedeApi) => [s.campus, s.lugar].filter((t) => t !== '').join(' · ');

/** Nombre del Club_Anfitrion para tarjetas y fichas; nunca muestra el ID interno (Req. 7.3, 7.5). */
export function nombreClub(e: Pick<EventoApi, 'club'>): string {
  return e.club?.nombre ?? 'Club no disponible';
}

/** Politica_Inscripcion en lenguaje claro (Req. 7.5). */
export function textoPolitica(e: Pick<EventoApi, 'politica' | 'universidadAnfitriona' | 'invitadas'>): string {
  switch (e.politica) {
    case 'SOLO_PROPIA':
      return `Solo para estudiantes de ${e.universidadAnfitriona}.`;
    case 'INVITADAS':
      return `Para estudiantes de ${e.universidadAnfitriona} y de ${lista(e.invitadas)}.`;
    case 'PUBLICO_GENERAL':
      return 'Abierto a estudiantes de cualquier universidad.';
  }
}

/** `lun 21 dic 2026, 10:00` */
export function fechaHora(iso: string): string {
  return formatearFechaHora(new Date(iso));
}

/** `lun 21 dic 2026, 10:00 – 12:00` (inicio y fin del mismo día, en Guayaquil). */
export function fechaYHoras(inicioIso: string, finIso: string): string {
  return `${fechaHora(inicioIso)} – ${partesLocales(new Date(finIso)).hora}`;
}

export interface BolsaVisible {
  etiqueta: string;
  disponibles: number;
  /** Aclaración de la bolsa, p. ej. `(externos)`. */
  detalle?: string;
}

/**
 * Cupos disponibles que se muestran a la Sesion (Req. 7.5). A un Estudiante, solo su bolsa, tal como
 * la calcula la API en `elegibilidad` (`tipo` y `disponibles`). Al Organizador, que no tiene bolsa
 * (`disponibles: null`), ambas bolsas del evento.
 */
export function cuposVisibles(e: EventoApi): BolsaVisible[] {
  const { tipo, disponibles } = e.elegibilidad;
  if (tipo !== undefined && disponibles !== null) {
    return [{ etiqueta: 'Cupos para ti', disponibles, detalle: tipo === 'INTERNA' ? '(internos)' : '(externos)' }];
  }
  return [
    { etiqueta: `Cupos para estudiantes de ${e.universidadAnfitriona}`, disponibles: e.disponibles.internos },
    { etiqueta: 'Cupos para otras universidades', disponibles: e.disponibles.externos },
  ];
}
