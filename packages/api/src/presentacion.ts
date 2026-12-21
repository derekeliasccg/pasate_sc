// Forma JSON de las respuestas de la API. Las fechas viajan en ISO 8601 UTC.
import { cupoInterno, type Club, type RegistroCuenta } from '@pasate/core';
import type { EventoConCupos } from './repositorio/tipos';

export interface OpcionesEventoJson {
  /** Incluir el Enlace_Acceso (solo a quien corresponde; Req. 7.10). */
  conEnlace: boolean;
  /** Club_Anfitrion resuelto; `null` si el club ya no existe en el Almacen_Datos. */
  club: Club | null;
}

/** Datos públicos mínimos del Club_Anfitrion que acompañan a cada evento (Req. 7.3, 7.5). */
export function clubResumenJson(club: Club) {
  return { id: club.id, nombre: club.nombre, tipo: club.tipo };
}

/** Evento para el Catalogo y la Ficha_Evento, con los cupos disponibles de cada bolsa. */
export function eventoJson(e: EventoConCupos, { conEnlace, club }: OpcionesEventoJson) {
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
  };
}

/** Datos de la propia Cuenta para `GET /yo`. Solo se entregan a su titular. */
export function cuentaJson(r: RegistroCuenta) {
  return {
    sub: r.sub,
    correo: r.correo,
    nombre: r.nombre,
    apellido: r.apellido,
    universidad: r.universidad,
    rol: r.rol,
    ...(r.clubId !== undefined ? { clubId: r.clubId } : {}),
    perfil: {
      ...(r.carrera !== undefined ? { carrera: r.carrera } : {}),
      ...(r.semestre !== undefined ? { semestre: r.semestre } : {}),
      intereses: [...r.intereses],
      ...(r.presentacion !== undefined ? { presentacion: r.presentacion } : {}),
    },
    esDemo: r.esDemo,
  };
}
