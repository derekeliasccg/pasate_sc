import type {
  Club,
  CuentaAutorizada,
  EstadoCupos,
  Evento,
  RegistroCuenta,
  Reserva,
  TipoReserva,
} from '@pasate/core';

/**
 * Resultado de la transacción de reserva.
 * - `DUPLICADA`: el estudiante ya tiene una Reserva en el evento.
 * - `CONDICION_EVENTO`: la bolsa está llena, el evento ya inició o no existe.
 * - `CONFLICTO`: DynamoDB canceló la transacción por un conflicto con otra transacción.
 * La reevaluación del motivo y los reintentos los hace la API, no el repositorio.
 */
export type ResultadoReserva =
  | { ok: true; reserva: Reserva }
  | { ok: false; causa: 'DUPLICADA' | 'CONDICION_EVENTO' | 'CONFLICTO' };

export type EventoConCupos = Evento & EstadoCupos;

/** Acceso a datos de Pásate. Las implementaciones (DynamoDB, memoria) comparten esta interfaz. */
export interface Repositorio {
  obtenerCuenta(sub: string): Promise<RegistroCuenta | null>;
  obtenerClub(id: string): Promise<Club | null>;
  crearEvento(e: Evento): Promise<void>;
  obtenerEvento(id: string): Promise<EventoConCupos | null>;
  /** Eventos ordenados por inicio ascendente (GSI1 `EVENTOS`). */
  listarEventos(): Promise<EventoConCupos[]>;
  /** Reserva del estudiante `sub` en el evento, o `null` (GetItem `EVENT#id` / `RES#sub`, lectura consistente). */
  obtenerReserva(eventoId: string, sub: string): Promise<Reserva | null>;
  /** Ids de los eventos en los que el estudiante `sub` tiene Reserva (Query GSI2 `USER#sub`). */
  listarIdsEventosReservados(sub: string): Promise<string[]>;
  /**
   * Reservas completas del estudiante `sub`, ordenadas por el inicio del evento (Query GSI2
   * `USER#sub`, paginada). Solo las de esa Cuenta (Req. 10.2).
   */
  listarReservasDeEstudiante(sub: string): Promise<Reserva[]>;
  /**
   * Eventos con los ids indicados (BatchGetItem en lotes de 100). Los ids repetidos se leen una vez
   * y los que no existen se omiten. El orden del resultado no está garantizado.
   */
  obtenerEventos(ids: readonly string[]): Promise<EventoConCupos[]>;
  /** Crea la Reserva y descuenta un cupo de su bolsa en una sola transacción condicional (Req. 9.1). */
  reservar(e: Evento, c: CuentaAutorizada, tipo: TipoReserva, ahora: Date): Promise<ResultadoReserva>;
}

/** Credencial de la Identidad_Local: `sub` y hash `scrypt`, nunca la contraseña. */
export interface CredencialLocal {
  sub: string;
  hash: string;
  sal: string;
}

/** Lectura de credenciales de la Identidad_Local (solo en el Entorno_Local). */
export interface RepositorioCredLocal {
  obtenerCredLocal(correo: string): Promise<CredencialLocal | null>;
}
