import type {
  CambiosPerfil,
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

/**
 * Resultado de marcar la Asistencia de una Reserva (Req. 11.5–11.8).
 * - `MARCADA`: la Reserva no tenía Asistencia; `asistenciaEn` es el momento de la marca.
 * - `YA_MARCADA`: la Reserva ya tenía Asistencia; `asistenciaEn` es la marca existente, sin cambios.
 * - `NO_EXISTE`: no hay Reserva con ese id en ese evento (incluye una Reserva de otro evento).
 */
export type ResultadoAsistencia =
  | { estado: 'MARCADA'; asistenciaEn: Date }
  | { estado: 'YA_MARCADA'; asistenciaEn: Date }
  | { estado: 'NO_EXISTE' };

/** Acceso a datos de Pásate. Las implementaciones (DynamoDB, memoria) comparten esta interfaz. */
export interface Repositorio {
  obtenerCuenta(sub: string): Promise<RegistroCuenta | null>;
  /**
   * Aplica los cambios del Perfil_Usuario al Registro_Cuenta existente de `sub` (UpdateItem
   * condicionado a que exista) y devuelve el registro actualizado, o `null` si no existe. Solo
   * recibe campos editables ya validados; nunca Universidad, Rol, Club ni correo (Req. 3.5, 3.6).
   */
  guardarPerfil(sub: string, cambios: CambiosPerfil): Promise<RegistroCuenta | null>;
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
  /**
   * Eventos del club, ordenados por inicio ascendente, incluidos los que ya terminaron (Query GSI2
   * `CLUB#<clubId>`, paginada; Req. 11.1).
   */
  listarEventosDeClub(clubId: string): Promise<EventoConCupos[]>;
  /**
   * Reservas del evento (Query `PK = EVENT#id AND begins_with(SK, 'RES#')`, paginada, lectura
   * consistente). Orden por `sub`, el de la clave de ordenación.
   */
  listarReservasDeEvento(eventoId: string): Promise<Reserva[]>;
  /**
   * Registros_Cuenta con los `sub` indicados (BatchGetItem en lotes de 100, lectura consistente).
   * Los repetidos se leen una vez y los que no existen se omiten. El orden no está garantizado.
   */
  obtenerCuentas(subs: readonly string[]): Promise<RegistroCuenta[]>;
  /**
   * Marca la Asistencia de la Reserva `reservaId` (el `sub` del estudiante) del evento, solo si existe
   * y aún no tiene Asistencia: la comprobación y la escritura son una sola operación condicional, así
   * que entre marcas simultáneas solo una resulta `MARCADA` (Req. 11.5–11.7).
   */
  marcarAsistencia(eventoId: string, reservaId: string, ahora: Date): Promise<ResultadoAsistencia>;
}

/** Credencial de la Identidad_Local: `sub` y hash `scrypt`, nunca la contraseña. */
export interface CredencialLocal {
  sub: string;
  hash: string;
  sal: string;
}

/** Resultado de crear una Cuenta en la Identidad_Local. */
export type ResultadoRegistroLocal = 'CREADA' | 'CORREO_EXISTENTE';

/** Credenciales y registro de la Identidad_Local (solo en el Entorno_Local). */
export interface RepositorioCredLocal {
  obtenerCredLocal(correo: string): Promise<CredencialLocal | null>;
  /**
   * Consume atómicamente una plaza del Tope_Registros con la misma condición que el
   * Disparador_Preregistro (`reservadorPlazaDynamo`). `false` si el tope ya estaba alcanzado.
   */
  reservarPlazaRegistro(tope: number): Promise<boolean>;
  /**
   * Crea la credencial `LOCALAUTH#<correo>` y el Registro_Cuenta `USER#<sub>` en una sola escritura
   * condicional: ninguna de las dos sobrescribe un ítem existente. `CORREO_EXISTENTE` si el correo
   * ya tenía credencial (no se escribe nada); lanza si el `sub` ya tenía Registro_Cuenta.
   */
  registrarCuentaLocal(correo: string, credencial: CredencialLocal, registro: RegistroCuenta): Promise<ResultadoRegistroLocal>;
}
