// Formas JSON de las respuestas de la Pasate_API (ver `packages/api/src/presentacion.ts`).
// Las fechas viajan como ISO 8601 UTC.
import type { Modalidad, Motivo, Politica, Rol, TipoClub, TipoReserva, Universidad } from '@pasate/core';

/** `GET /yo`: la Cuenta de la Sesion. La interfaz se decide con este `rol` (Req. 1.9). */
export interface CuentaApi {
  sub: string;
  correo: string;
  nombre: string;
  apellido: string;
  universidad: Universidad;
  rol: Rol;
  clubId?: string;
  perfil: {
    carrera?: string;
    semestre?: number;
    intereses: string[];
    presentacion?: string;
  };
  esDemo: boolean;
}

export interface SedeApi {
  campus: string;
  lugar: string;
}

/** Club_Anfitrion que acompaña a cada evento. */
export interface ClubResumenApi {
  id: string;
  nombre: string;
  tipo: TipoClub;
}

/**
 * Estado_Elegibilidad de la Sesion para un evento, calculado por la API con `evaluarElegibilidad`.
 * `tipo` se omite para organizadores; `motivo` solo en NO_PUEDE_RESERVAR; `disponibles` es `null`
 * para organizadores.
 */
export interface ElegibilidadApi {
  estado: 'PUEDE_RESERVAR' | 'YA_RESERVADO' | 'NO_PUEDE_RESERVAR';
  motivo?: Motivo;
  texto?: string;
  tipo?: TipoReserva;
  disponibles: number | null;
}

/** Evento del Catalogo y de la Ficha_Evento. */
export interface EventoApi {
  id: string;
  titulo: string;
  descripcion: string;
  facilitador: { nombre: string; resena: string };
  inicio: string;
  fin: string;
  modalidad: Modalidad;
  sede?: SedeApi;
  enlaceAcceso?: string;
  instrucciones: string;
  aforo: number;
  politica: Politica;
  invitadas: Universidad[];
  cupoExterno: number;
  cupoInterno: number;
  disponibles: { internos: number; externos: number };
  /** `null` si el club ya no existe en el Almacen_Datos. */
  club: ClubResumenApi | null;
  universidadAnfitriona: Universidad;
  esDemo: boolean;
  elegibilidad: ElegibilidadApi;
}

/** `POST /eventos/:id/reservas` → 201. */
export interface ReservaCreadaApi {
  reserva: { eventoId: string; tipo: TipoReserva; creadaEn: string };
  evento: Pick<EventoApi, 'id' | 'titulo' | 'inicio' | 'fin' | 'modalidad' | 'universidadAnfitriona'>;
  sede?: SedeApi;
  instrucciones: string;
  enlaceAcceso?: string;
}

/**
 * Reserva propia de `GET /yo/reservas` (Mis_Reservas, Req. 10.1). `enlaceAcceso` solo viene en
 * eventos Virtuales o Híbridos; `asistencia` es la fecha de la marca en ISO o `null` si falta.
 */
export interface MiReservaApi {
  eventoId: string;
  titulo: string;
  inicio: string;
  fin: string;
  modalidad: Modalidad;
  universidadAnfitriona: Universidad;
  club: ClubResumenApi | null;
  sede?: SedeApi;
  instrucciones: string;
  enlaceAcceso?: string;
  tipo: TipoReserva;
  creadaEn: string;
  asistencia: string | null;
  esDemo: boolean;
}
