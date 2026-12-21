// Conversión entre el dominio de @pasate/core y los ítems de la tabla única `Pasate`.
// Las fechas se guardan como ISO 8601 UTC; en el dominio son `Date`.
import type {
  Club,
  EstadoCupos,
  Evento,
  Facilitador,
  Modalidad,
  Politica,
  RegistroCuenta,
  Reserva,
  Rol,
  Sede,
  TipoClub,
  TipoReserva,
  Universidad,
} from '@pasate/core';
import type { EventoConCupos } from './tipos';

export const clave = {
  cuenta: (sub: string) => ({ PK: `USER#${sub}`, SK: 'PERFIL' }),
  club: (id: string) => ({ PK: `CLUB#${id}`, SK: 'PERFIL' }),
  evento: (id: string) => ({ PK: `EVENT#${id}`, SK: 'META' }),
  reserva: (eventoId: string, sub: string) => ({ PK: `EVENT#${eventoId}`, SK: `RES#${sub}` }),
  contadorRegistros: () => ({ PK: 'COUNTER#REGISTROS', SK: 'TOTAL' }),
  /** Credencial de la Identidad_Local (solo en el Entorno_Local). El correo va en minúsculas. */
  credLocal: (correo: string) => ({ PK: `LOCALAUTH#${correo.trim().toLowerCase()}`, SK: 'CRED' }),
};

export const GSI1PK_EVENTOS = 'EVENTOS';
export const GSI1PK_CLUBES = 'CLUBES';

export interface ItemCuenta {
  PK: string;
  SK: string;
  entidad: 'CUENTA';
  sub: string;
  correo: string;
  nombre: string;
  apellido: string;
  universidad: Universidad;
  rol: Rol;
  clubId?: string;
  carrera?: string;
  semestre?: number;
  intereses?: string[];
  presentacion?: string;
  esDemo: boolean;
  creadoPorRegistro: boolean;
}

export interface ItemClub {
  PK: string;
  SK: string;
  GSI1PK: 'CLUBES';
  GSI1SK: string;
  entidad: 'CLUB';
  id: string;
  nombre: string;
  tipo: TipoClub;
  universidad: Universidad;
  descripcion: string;
  enlaces?: string[];
  correoContacto?: string;
  esDemo: boolean;
}

export interface ItemEvento extends EstadoCupos {
  PK: string;
  SK: string;
  GSI1PK: typeof GSI1PK_EVENTOS;
  GSI1SK: string;
  GSI2PK: string;
  GSI2SK: string;
  entidad: 'EVENTO';
  id: string;
  titulo: string;
  descripcion: string;
  facilitador: Facilitador;
  inicio: string;
  fin: string;
  modalidad: Modalidad;
  sede?: Sede;
  enlaceAcceso?: string;
  instrucciones: string;
  aforo: number;
  politica: Politica;
  invitadas: Universidad[];
  cupoExterno: number;
  clubId: string;
  universidadAnfitriona: Universidad;
  esDemo: boolean;
}

export interface ItemReserva {
  PK: string;
  SK: string;
  GSI2PK: string;
  GSI2SK: string;
  entidad: 'RESERVA';
  eventoId: string;
  sub: string;
  universidadEstudiante: Universidad;
  universidadAnfitriona: Universidad;
  tipo: TipoReserva;
  creadaEn: string;
  asistenciaEn?: string;
  esDemo: boolean;
}

/** Contador de Cuentas creadas por registro (Tope_Registros). */
export interface ItemContador {
  PK: string;
  SK: string;
  entidad: 'CONTADOR';
  valor: number;
}

/** Usuario de la Identidad_Local: hash `scrypt` y sal en base64, nunca la contraseña. */
export interface ItemCredLocal {
  PK: string;
  SK: string;
  entidad: 'CRED_LOCAL';
  sub: string;
  hash: string;
  sal: string;
  esDemo: boolean;
}

export function cuentaAItem(r: RegistroCuenta): ItemCuenta {
  return {
    ...clave.cuenta(r.sub),
    entidad: 'CUENTA',
    sub: r.sub,
    correo: r.correo,
    nombre: r.nombre,
    apellido: r.apellido,
    universidad: r.universidad,
    rol: r.rol,
    ...(r.clubId !== undefined ? { clubId: r.clubId } : {}),
    ...(r.carrera !== undefined ? { carrera: r.carrera } : {}),
    ...(r.semestre !== undefined ? { semestre: r.semestre } : {}),
    intereses: [...r.intereses],
    ...(r.presentacion !== undefined ? { presentacion: r.presentacion } : {}),
    esDemo: r.esDemo,
    creadoPorRegistro: r.creadoPorRegistro,
  };
}

/** El club se indexa en GSI1 `CLUBES` por `<universidad>#<nombre>` (lista y filtro por Universidad). */
export function clubAItem(c: Club): ItemClub {
  return {
    ...clave.club(c.id),
    GSI1PK: GSI1PK_CLUBES,
    GSI1SK: `${c.universidad}#${c.nombre}`,
    entidad: 'CLUB',
    id: c.id,
    nombre: c.nombre,
    tipo: c.tipo,
    universidad: c.universidad,
    descripcion: c.descripcion,
    enlaces: [...c.enlaces],
    ...(c.correoContacto !== undefined ? { correoContacto: c.correoContacto } : {}),
    esDemo: c.esDemo,
  };
}

export function contadorRegistrosAItem(valor: number): ItemContador {
  return { ...clave.contadorRegistros(), entidad: 'CONTADOR', valor };
}

export function credLocalAItem(correo: string, sub: string, hash: string, sal: string, esDemo: boolean): ItemCredLocal {
  return { ...clave.credLocal(correo), entidad: 'CRED_LOCAL', sub, hash, sal, esDemo };
}

export function itemACuenta(item: ItemCuenta): RegistroCuenta {
  return {
    sub: item.sub,
    universidad: item.universidad,
    rol: item.rol,
    ...(item.clubId !== undefined ? { clubId: item.clubId } : {}),
    correo: item.correo,
    nombre: item.nombre,
    apellido: item.apellido,
    ...(item.carrera !== undefined ? { carrera: item.carrera } : {}),
    ...(item.semestre !== undefined ? { semestre: item.semestre } : {}),
    intereses: item.intereses ?? [],
    ...(item.presentacion !== undefined ? { presentacion: item.presentacion } : {}),
    esDemo: item.esDemo,
    creadoPorRegistro: item.creadoPorRegistro,
  };
}

export function itemAClub(item: ItemClub): Club {
  return {
    id: item.id,
    nombre: item.nombre,
    tipo: item.tipo,
    universidad: item.universidad,
    descripcion: item.descripcion,
    enlaces: item.enlaces ?? [],
    ...(item.correoContacto !== undefined ? { correoContacto: item.correoContacto } : {}),
    esDemo: item.esDemo,
  };
}

/** Clave de orden por inicio de los índices: `<inicioISO>#<id>`. */
function claveOrden(inicio: Date, id: string): string {
  return `${inicio.toISOString()}#${id}`;
}

export function eventoAItem(
  e: Evento,
  cupos: EstadoCupos = { reservasInternas: 0, reservasExternas: 0 },
): ItemEvento {
  const orden = claveOrden(e.inicio, e.id);
  return {
    ...clave.evento(e.id),
    GSI1PK: GSI1PK_EVENTOS,
    GSI1SK: orden,
    GSI2PK: `CLUB#${e.clubId}`,
    GSI2SK: orden,
    entidad: 'EVENTO',
    id: e.id,
    titulo: e.titulo,
    descripcion: e.descripcion,
    facilitador: { nombre: e.facilitador.nombre, resena: e.facilitador.resena },
    inicio: e.inicio.toISOString(),
    fin: e.fin.toISOString(),
    modalidad: e.modalidad,
    ...(e.sede !== undefined ? { sede: { campus: e.sede.campus, lugar: e.sede.lugar } } : {}),
    ...(e.enlaceAcceso !== undefined ? { enlaceAcceso: e.enlaceAcceso } : {}),
    instrucciones: e.instrucciones,
    aforo: e.aforo,
    politica: e.politica,
    invitadas: [...e.invitadas],
    cupoExterno: e.cupoExterno,
    clubId: e.clubId,
    universidadAnfitriona: e.universidadAnfitriona,
    esDemo: e.esDemo,
    reservasInternas: cupos.reservasInternas,
    reservasExternas: cupos.reservasExternas,
  };
}

export function itemAEvento(item: ItemEvento): EventoConCupos {
  return {
    id: item.id,
    titulo: item.titulo,
    descripcion: item.descripcion,
    facilitador: { nombre: item.facilitador.nombre, resena: item.facilitador.resena },
    inicio: new Date(item.inicio),
    fin: new Date(item.fin),
    modalidad: item.modalidad,
    ...(item.sede !== undefined ? { sede: { campus: item.sede.campus, lugar: item.sede.lugar } } : {}),
    ...(item.enlaceAcceso !== undefined ? { enlaceAcceso: item.enlaceAcceso } : {}),
    instrucciones: item.instrucciones,
    aforo: item.aforo,
    politica: item.politica,
    invitadas: [...(item.invitadas ?? [])],
    cupoExterno: item.cupoExterno,
    clubId: item.clubId,
    universidadAnfitriona: item.universidadAnfitriona,
    esDemo: item.esDemo,
    reservasInternas: item.reservasInternas ?? 0,
    reservasExternas: item.reservasExternas ?? 0,
  };
}

/** La Reserva se indexa en GSI2 por estudiante y por el inicio del evento (Mis_Reservas). */
export function reservaAItem(r: Reserva, inicioEvento: Date): ItemReserva {
  return {
    ...clave.reserva(r.eventoId, r.sub),
    GSI2PK: `USER#${r.sub}`,
    GSI2SK: claveOrden(inicioEvento, r.eventoId),
    entidad: 'RESERVA',
    eventoId: r.eventoId,
    sub: r.sub,
    universidadEstudiante: r.universidadEstudiante,
    universidadAnfitriona: r.universidadAnfitriona,
    tipo: r.tipo,
    creadaEn: r.creadaEn.toISOString(),
    ...(r.asistenciaEn !== undefined ? { asistenciaEn: r.asistenciaEn.toISOString() } : {}),
    esDemo: r.esDemo,
  };
}

export function itemAReserva(item: ItemReserva): Reserva {
  return {
    eventoId: item.eventoId,
    sub: item.sub,
    universidadEstudiante: item.universidadEstudiante,
    universidadAnfitriona: item.universidadAnfitriona,
    tipo: item.tipo,
    creadaEn: new Date(item.creadaEn),
    ...(item.asistenciaEn !== undefined ? { asistenciaEn: new Date(item.asistenciaEn) } : {}),
    esDemo: item.esDemo,
  };
}
