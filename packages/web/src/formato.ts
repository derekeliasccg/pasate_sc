// Textos de presentación. Las fechas se muestran siempre en Zona_Horaria_Guayaquil con las
// funciones de `@pasate/core` (Req. 15.4).
import { formatearFechaHora, partesLocales, type Modalidad, type Politica, type Universidad } from '@pasate/core';
import type { CuentaApi, EventoApi } from './api/tipos';

export const TEXTO_MODALIDAD: Readonly<Record<Modalidad, string>> = {
  PRESENCIAL: 'Presencial',
  VIRTUAL: 'Virtual',
  HIBRIDA: 'Híbrida',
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
}

/**
 * Cupos disponibles que se muestran a la Sesion: a un Estudiante, solo su bolsa (interna si es de la
 * Universidad_Anfitriona, externa si no); al Organizador, ambas. Es solo presentación: la decisión
 * de reservar la toma la API, que ya envía `elegibilidad`; la tarea 3.9 la muestra junto al botón.
 */
export function bolsasVisibles(cuenta: CuentaApi, e: EventoApi): BolsaVisible[] {
  const interna = { etiqueta: `Cupos para estudiantes de ${e.universidadAnfitriona}`, disponibles: e.disponibles.internos };
  const externa = { etiqueta: 'Cupos para otras universidades', disponibles: e.disponibles.externos };
  if (cuenta.rol === 'ESTUDIANTE') return [cuenta.universidad === e.universidadAnfitriona ? interna : externa];
  return [interna, externa];
}
