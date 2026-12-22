// Forma JSON de las respuestas de la API. Las fechas viajan en ISO 8601 UTC.
import {
  capacidadDeBolsa,
  clasificar,
  cupoInterno,
  TEXTO_MOTIVO,
  type Club,
  type ConteosEvento,
  type CuentaAutorizada,
  type Elegibilidad,
  type Evento,
  type Motivo,
  type RegistroCuenta,
  type Reserva,
  type TipoReserva,
} from '@pasate/core';
import type { EventoConCupos } from './repositorio/tipos';

/**
 * Estado_Elegibilidad tal como viaja en el Catalogo y la Ficha_Evento (Req. 7.6).
 * - `tipo`: bolsa del estudiante (INTERNA o EXTERNA); se omite para organizadores.
 * - `motivo` y `texto`: solo en NO_PUEDE_RESERVAR; YA_RESERVADO lleva solo `texto`.
 * - `disponibles`: cupos libres en la bolsa del estudiante; `null` para organizadores.
 */
export interface ElegibilidadJson {
  estado: Elegibilidad['estado'];
  motivo?: Motivo;
  texto?: string;
  tipo?: TipoReserva;
  disponibles: number | null;
}

/** Traduce el resultado de `evaluarElegibilidad` a JSON, completando la bolsa y los cupos libres. */
export function elegibilidadJson(eleg: Elegibilidad, cuenta: CuentaAutorizada, e: EventoConCupos): ElegibilidadJson {
  const esEstudiante = cuenta.rol === 'ESTUDIANTE';
  const tipo = clasificar(cuenta.universidad, e.universidadAnfitriona);
  const ocupados = tipo === 'INTERNA' ? e.reservasInternas : e.reservasExternas;
  const libres = Math.max(0, capacidadDeBolsa(e, tipo) - ocupados);
  const bolsa = esEstudiante ? { tipo } : {};
  switch (eleg.estado) {
    case 'PUEDE_RESERVAR':
      return { estado: eleg.estado, tipo: eleg.tipo, disponibles: eleg.disponibles };
    case 'YA_RESERVADO':
      return { estado: eleg.estado, texto: TEXTO_MOTIVO.YA_RESERVADO(e), ...bolsa, disponibles: libres };
    case 'NO_PUEDE_RESERVAR':
      return { estado: eleg.estado, motivo: eleg.motivo, texto: eleg.texto, ...bolsa, disponibles: eleg.disponibles };
  }
}

export interface OpcionesEventoJson {
  /** Incluir el Enlace_Acceso (solo a quien corresponde; Req. 7.10). */
  conEnlace: boolean;
  /** Club_Anfitrion resuelto; `null` si el club ya no existe en el Almacen_Datos. */
  club: Club | null;
  /** Estado_Elegibilidad de la Sesion para este evento (`evaluarElegibilidad`). */
  elegibilidad: ElegibilidadJson;
}

/** Datos públicos mínimos del Club_Anfitrion que acompañan a cada evento (Req. 7.3, 7.5). */
export function clubResumenJson(club: Club) {
  return { id: club.id, nombre: club.nombre, tipo: club.tipo };
}

/** Evento para el Catalogo y la Ficha_Evento, con los cupos disponibles de cada bolsa. */
export function eventoJson(e: EventoConCupos, { conEnlace, club, elegibilidad }: OpcionesEventoJson) {
  const interno = cupoInterno(e);
  return {
    id: e.id,
    titulo: e.titulo,
    descripcion: e.descripcion,
    facilitador: { nombre: e.facilitador.nombre, resena: e.facilitador.resena },
    inicio: e.inicio.toISOString(),
    fin: e.fin.toISOString(),
    modalidad: e.modalidad,
    ...(e.sede ? { sede: { campus: e.sede.campus, lugar: e.sede.lugar } } : {}),
    ...(conEnlace && e.enlaceAcceso ? { enlaceAcceso: e.enlaceAcceso } : {}),
    instrucciones: e.instrucciones,
    aforo: e.aforo,
    politica: e.politica,
    invitadas: [...e.invitadas],
    cupoExterno: e.cupoExterno,
    cupoInterno: interno,
    disponibles: {
      internos: Math.max(0, interno - e.reservasInternas),
      externos: Math.max(0, e.cupoExterno - e.reservasExternas),
    },
    club: club && club.id === e.clubId ? clubResumenJson(club) : null,
    universidadAnfitriona: e.universidadAnfitriona,
    esDemo: e.esDemo,
    elegibilidad,
  };
}

/**
 * Enlace_Acceso que recibe quien tiene Reserva en el evento (`puedeVerEnlace` es verdadero por la
 * Reserva): solo si la Modalidad es Virtual o Hibrida (Req. 8.12, 10.1).
 */
export function enlaceParaReserva(e: Pick<Evento, 'modalidad' | 'enlaceAcceso'>): string | undefined {
  return e.modalidad === 'PRESENCIAL' ? undefined : e.enlaceAcceso;
}

/**
 * Reserva propia para Mis_Reservas (`GET /yo/reservas`, Req. 10.1): datos del evento para llegar
 * (Sede, Instrucciones_Visitantes, Enlace_Acceso si aplica) y el estado de Asistencia.
 */
export function miReservaJson(r: Reserva, e: EventoConCupos, club: Club | null) {
  const enlace = enlaceParaReserva(e);
  return {
    eventoId: e.id,
    titulo: e.titulo,
    inicio: e.inicio.toISOString(),
    fin: e.fin.toISOString(),
    modalidad: e.modalidad,
    universidadAnfitriona: e.universidadAnfitriona,
    club: club && club.id === e.clubId ? clubResumenJson(club) : null,
    ...(e.sede ? { sede: { campus: e.sede.campus, lugar: e.sede.lugar } } : {}),
    instrucciones: e.instrucciones,
    ...(enlace !== undefined ? { enlaceAcceso: enlace } : {}),
    tipo: r.tipo,
    creadaEn: r.creadaEn.toISOString(),
    asistencia: r.asistenciaEn ? r.asistenciaEn.toISOString() : null,
    esDemo: e.esDemo,
  };
}

/**
 * Datos básicos de un evento del club para el Panel_Organizador (Mis eventos y reservas del
 * evento): identificación, horario, aforo, bolsas y cupos libres de cada una.
 *
 * Los cupos libres se calculan con los `conteos` del panel (capacidad de la bolsa − reservas de esa
 * bolsa), no con los contadores del evento: así salen del mismo conjunto de Reservas y el panel
 * nunca muestra un cupo como libre y reservado a la vez, aunque los contadores leídos estén
 * atrasados (p. ej. GSI2) o se confirme una Reserva entre las dos lecturas. Nunca negativos.
 */
export function eventoClubJson(e: Evento, conteos: Pick<ConteosEvento, 'reservasExternas' | 'internas'>) {
  const interno = cupoInterno(e);
  return {
    id: e.id,
    titulo: e.titulo,
    inicio: e.inicio.toISOString(),
    fin: e.fin.toISOString(),
    modalidad: e.modalidad,
    politica: e.politica,
    universidadAnfitriona: e.universidadAnfitriona,
    aforo: e.aforo,
    cupoExterno: e.cupoExterno,
    cupoInterno: interno,
    disponibles: {
      internos: Math.max(0, interno - conteos.internas.reservas),
      externos: Math.max(0, e.cupoExterno - conteos.reservasExternas),
    },
    esDemo: e.esDemo,
  };
}

/**
 * Datos de la propia Cuenta para `GET /yo` y `PUT /yo/perfil`. Solo se entregan a su titular.
 * Para un Organizador, `club` es el resumen de su Club (o `null` si ya no existe) para mostrarlo en
 * Mi perfil (Req. 3.3); `club` debe ser el Club del `clubId` del Registro_Cuenta.
 */
export function cuentaJson(r: RegistroCuenta, club: Club | null = null) {
  return {
    sub: r.sub,
    correo: r.correo,
    nombre: r.nombre,
    apellido: r.apellido,
    universidad: r.universidad,
    rol: r.rol,
    ...(r.clubId !== undefined ? { clubId: r.clubId } : {}),
    ...(r.rol === 'ORGANIZADOR' ? { club: club && club.id === r.clubId ? clubResumenJson(club) : null } : {}),
    perfil: {
      ...(r.carrera !== undefined ? { carrera: r.carrera } : {}),
      ...(r.semestre !== undefined ? { semestre: r.semestre } : {}),
      intereses: [...r.intereses],
      ...(r.presentacion !== undefined ? { presentacion: r.presentacion } : {}),
    },
    esDemo: r.esDemo,
  };
}
