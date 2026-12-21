// Tipos de dominio del Modulo_Reglas. Sin E/S: solo tipos y listas de valores.

export const UNIVERSIDADES = ['ESPOL', 'UG', 'UCSG'] as const;
export type Universidad = (typeof UNIVERSIDADES)[number];

export const ROLES = ['ESTUDIANTE', 'ORGANIZADOR'] as const;
export type Rol = (typeof ROLES)[number];

export const POLITICAS = ['SOLO_PROPIA', 'INVITADAS', 'PUBLICO_GENERAL'] as const;
export type Politica = (typeof POLITICAS)[number];

export const MODALIDADES = ['PRESENCIAL', 'VIRTUAL', 'HIBRIDA'] as const;
export type Modalidad = (typeof MODALIDADES)[number];

export const TIPOS_CLUB = ['CLUB', 'CAPITULO', 'RAMA', 'ASOCIACION'] as const;
export type TipoClub = (typeof TIPOS_CLUB)[number];

export const TIPOS_RESERVA = ['INTERNA', 'EXTERNA'] as const;
export type TipoReserva = (typeof TIPOS_RESERVA)[number];

export const MOTIVOS = [
  'NO_ES_ESTUDIANTE',
  'EVENTO_INICIADO',
  'SOLO_UNIVERSIDAD_ANFITRIONA',
  'UNIVERSIDAD_NO_INVITADA',
  'YA_RESERVADO',
  'CUPOS_INTERNOS_AGOTADOS',
  'CUPOS_EXTERNOS_AGOTADOS',
] as const;
export type Motivo = (typeof MOTIVOS)[number];

/** Datos de autorización derivados del Registro_Cuenta en el servidor. */
export interface CuentaAutorizada {
  sub: string;
  universidad: Universidad;
  rol: Rol;
  clubId?: string;
}

/** Registro_Cuenta: única fuente de Universidad, Rol y Club para autorizar. */
export interface RegistroCuenta extends CuentaAutorizada {
  correo: string;
  nombre: string;
  apellido: string;
  carrera?: string;
  semestre?: number;
  intereses: string[];
  presentacion?: string;
  esDemo: boolean;
  creadoPorRegistro: boolean;
}

export interface Club {
  id: string;
  nombre: string;
  tipo: TipoClub;
  universidad: Universidad;
  descripcion: string;
  enlaces: string[];
  correoContacto?: string;
  esDemo: boolean;
}

export interface Facilitador {
  nombre: string;
  resena: string;
}

export interface Sede {
  campus: string;
  lugar: string;
}

/** Evento en el dominio. `inicio` y `fin` son instantes; la persistencia los guarda en ISO 8601 UTC. */
export interface Evento {
  id: string;
  titulo: string;
  descripcion: string;
  facilitador: Facilitador;
  inicio: Date;
  fin: Date;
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

export interface EstadoCupos {
  reservasInternas: number;
  reservasExternas: number;
}

export interface Reserva {
  eventoId: string;
  sub: string;
  universidadEstudiante: Universidad;
  universidadAnfitriona: Universidad;
  tipo: TipoReserva;
  creadaEn: Date;
  asistenciaEn?: Date;
  esDemo: boolean;
}

export type Elegibilidad =
  | { estado: 'PUEDE_RESERVAR'; tipo: TipoReserva; disponibles: number }
  | { estado: 'YA_RESERVADO' }
  | { estado: 'NO_PUEDE_RESERVAR'; motivo: Motivo; texto: string; disponibles: number | null };

/** Error de validación de un campo, tal como viaja en `Respuesta_Error.campos`. */
export interface CampoError {
  campo: string;
  mensaje: string;
}

/** Cuerpo JSON de toda respuesta de error de la Pasate_API. */
export interface RespuestaError {
  codigo: string;
  mensaje: string;
  idSolicitud: string;
  campos?: CampoError[];
}
