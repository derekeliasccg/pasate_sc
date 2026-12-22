// Repositorio en memoria con la misma interfaz que RepositorioDynamo. Lo usan las pruebas de la
// API y de propiedades. La reserva es indivisible: `reservarAhora` comprueba y escribe sin
// `await` intermedios, así que dentro de un solo hilo ninguna otra operación se intercala.
// Las condiciones replican las de la transacción de DynamoDB (`dynamo.ts`).
import {
  capacidadDeBolsa,
  type CambiosPerfil,
  type Club,
  type CuentaAutorizada,
  type Evento,
  type RegistroCuenta,
  type Reserva,
  type TipoReserva,
} from '@pasate/core';
import type {
  CredencialLocal,
  EventoConCupos,
  Repositorio,
  RepositorioCredLocal,
  ResultadoAsistencia,
  ResultadoRegistroLocal,
  ResultadoReserva,
} from './tipos';

const CAMPO_CONTADOR: Readonly<Record<TipoReserva, 'reservasInternas' | 'reservasExternas'>> = {
  INTERNA: 'reservasInternas',
  EXTERNA: 'reservasExternas',
};

/** Datos de un intento de reserva, para el gancho de pruebas `antesDeReservar`. */
export interface IntentoReserva {
  evento: Evento;
  cuenta: CuentaAutorizada;
  tipo: TipoReserva;
  ahora: Date;
}

/** Clave de una Reserva en el mapa `reservas`: `<eventoId>#<sub>` (equivale a `EVENT#id` / `RES#sub`). */
export const claveReservaMemoria = (eventoId: string, sub: string) => `${eventoId}#${sub}`;

/** Copia profunda para que nadie modifique el estado interno a través de un valor devuelto. */
const copia = <T>(valor: T): T => structuredClone(valor);

export class RepositorioMemoria implements Repositorio, RepositorioCredLocal {
  readonly cuentas = new Map<string, RegistroCuenta>();
  readonly clubes = new Map<string, Club>();
  readonly eventos = new Map<string, EventoConCupos>();
  readonly reservas = new Map<string, Reserva>();
  /** Credenciales de la Identidad_Local, por correo en minúsculas. */
  readonly credenciales = new Map<string, CredencialLocal>();
  /** `valor` de `COUNTER#REGISTROS` (Tope_Registros); `undefined` si el contador no existe. */
  contadorRegistros: number | undefined;

  /**
   * Gancho de pruebas que se ejecuta al empezar cada `reservar`, antes de comprobar las condiciones.
   * Si devuelve `'CONFLICTO'`, la transacción se cancela sin cambios, como un `TransactionConflict`
   * de DynamoDB. Puede modificar el estado (p. ej. con `reservarAhora`) para simular una carrera.
   */
  antesDeReservar: ((intento: IntentoReserva) => 'CONFLICTO' | void) | undefined;

  async obtenerCredLocal(correo: string): Promise<CredencialLocal | null> {
    const cred = this.credenciales.get(correo.trim().toLowerCase());
    return cred ? copia(cred) : null;
  }

  /** Misma condición que `reservadorPlazaDynamo`: sin contador o `valor < tope`, con tope entero ≥ 1. */
  async reservarPlazaRegistro(tope: number): Promise<boolean> {
    if (!Number.isSafeInteger(tope) || tope < 1) return false;
    const valor = this.contadorRegistros ?? 0;
    if (valor >= tope) return false;
    this.contadorRegistros = valor + 1;
    return true;
  }

  /** Síncrona e indivisible, como la transacción condicional de DynamoDB. */
  async registrarCuentaLocal(correo: string, credencial: CredencialLocal, registro: RegistroCuenta): Promise<ResultadoRegistroLocal> {
    const claveCorreo = correo.trim().toLowerCase();
    if (this.credenciales.has(claveCorreo)) return 'CORREO_EXISTENTE';
    if (this.cuentas.has(registro.sub)) throw new Error('Ya existe un Registro_Cuenta con ese sub.');
    this.credenciales.set(claveCorreo, copia(credencial));
    this.cuentas.set(registro.sub, copia(registro));
    return 'CREADA';
  }

  async obtenerCuenta(sub: string): Promise<RegistroCuenta | null> {
    const cuenta = this.cuentas.get(sub);
    return cuenta ? copia(cuenta) : null;
  }

  async guardarPerfil(sub: string, cambios: CambiosPerfil): Promise<RegistroCuenta | null> {
    const cuenta = this.cuentas.get(sub);
    if (!cuenta) return null;
    // Solo los campos editables conocidos, igual que `CAMPOS_PERFIL` en el repositorio DynamoDB.
    if (cambios.nombre !== undefined) cuenta.nombre = cambios.nombre;
    if (cambios.apellido !== undefined) cuenta.apellido = cambios.apellido;
    if (cambios.carrera !== undefined) cuenta.carrera = cambios.carrera;
    if (cambios.semestre !== undefined) cuenta.semestre = cambios.semestre;
    if (cambios.intereses !== undefined) cuenta.intereses = [...cambios.intereses];
    if (cambios.presentacion !== undefined) cuenta.presentacion = cambios.presentacion;
    return copia(cuenta);
  }

  async obtenerClub(id: string): Promise<Club | null> {
    const club = this.clubes.get(id);
    return club ? copia(club) : null;
  }

  async crearEvento(e: Evento): Promise<void> {
    if (this.eventos.has(e.id)) {
      const error = new Error('El evento ya existe.');
      error.name = 'ConditionalCheckFailedException';
      throw error;
    }
    this.eventos.set(e.id, { ...copia(e), reservasInternas: 0, reservasExternas: 0 });
  }

  async obtenerEvento(id: string): Promise<EventoConCupos | null> {
    const e = this.eventos.get(id);
    return e ? copia(e) : null;
  }

  async listarEventos(): Promise<EventoConCupos[]> {
    return [...this.eventos.values()]
      .sort((a, b) => a.inicio.getTime() - b.inicio.getTime() || a.id.localeCompare(b.id))
      .map(copia);
  }

  async obtenerReserva(eventoId: string, sub: string): Promise<Reserva | null> {
    const r = this.reservas.get(claveReservaMemoria(eventoId, sub));
    return r ? copia(r) : null;
  }

  async listarIdsEventosReservados(sub: string): Promise<string[]> {
    return [...this.reservas.values()].filter((r) => r.sub === sub).map((r) => r.eventoId);
  }

  async listarReservasDeEstudiante(sub: string): Promise<Reserva[]> {
    // Mismo orden que GSI2SK `<inicioISO>#<eventoId>`; si el evento ya no existe, va al principio.
    const inicio = (r: Reserva) => this.eventos.get(r.eventoId)?.inicio.getTime() ?? 0;
    return [...this.reservas.values()]
      .filter((r) => r.sub === sub)
      .sort((a, b) => inicio(a) - inicio(b) || a.eventoId.localeCompare(b.eventoId))
      .map(copia);
  }

  async obtenerEventos(ids: readonly string[]): Promise<EventoConCupos[]> {
    return [...new Set(ids)].flatMap((id) => {
      const e = this.eventos.get(id);
      return e ? [copia(e)] : [];
    });
  }

  async obtenerCuentas(subs: readonly string[]): Promise<RegistroCuenta[]> {
    return [...new Set(subs)].flatMap((sub) => {
      const cuenta = this.cuentas.get(sub);
      return cuenta ? [copia(cuenta)] : [];
    });
  }

  async listarEventosDeClub(clubId: string): Promise<EventoConCupos[]> {
    // Mismo orden que GSI2SK `<inicioISO>#<id>`.
    return [...this.eventos.values()]
      .filter((e) => e.clubId === clubId)
      .sort((a, b) => a.inicio.getTime() - b.inicio.getTime() || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
      .map(copia);
  }

  async listarReservasDeEvento(eventoId: string): Promise<Reserva[]> {
    // Mismo orden que la clave de ordenación `RES#<sub>`.
    return [...this.reservas.values()]
      .filter((r) => r.eventoId === eventoId)
      .sort((a, b) => (a.sub < b.sub ? -1 : a.sub > b.sub ? 1 : 0))
      .map(copia);
  }

  /**
   * Síncrona e indivisible, como el `UpdateItem` condicionado de DynamoDB: comprueba y escribe sin
   * `await` intermedios, así que entre marcas simultáneas solo una resulta `MARCADA` (Req. 11.7).
   */
  async marcarAsistencia(eventoId: string, reservaId: string, ahora: Date): Promise<ResultadoAsistencia> {
    const reserva = this.reservas.get(claveReservaMemoria(eventoId, reservaId));
    if (!reserva || reserva.eventoId !== eventoId) return { estado: 'NO_EXISTE' };
    if (reserva.asistenciaEn !== undefined) return { estado: 'YA_MARCADA', asistenciaEn: new Date(reserva.asistenciaEn.getTime()) };
    reserva.asistenciaEn = new Date(ahora.getTime());
    return { estado: 'MARCADA', asistenciaEn: new Date(ahora.getTime()) };
  }

  async reservar(e: Evento, c: CuentaAutorizada, tipo: TipoReserva, ahora: Date): Promise<ResultadoReserva> {
    if (this.antesDeReservar?.({ evento: e, cuenta: c, tipo, ahora }) === 'CONFLICTO') {
      return { ok: false, causa: 'CONFLICTO' };
    }
    return this.reservarAhora(e, c, tipo, ahora);
  }

  /**
   * Transacción síncrona: las mismas condiciones que `TransactWriteItems` en DynamoDB.
   * 1. Sin Reserva previa del estudiante en el evento → si no, `DUPLICADA`.
   * 2. El evento existe, el contador de su bolsa es menor que la capacidad y `inicio > ahora`
   *    → si no, `CONDICION_EVENTO`.
   * Solo si ambas se cumplen se guarda la Reserva y sube el contador de su bolsa (Req. 9.1, 9.5).
   */
  reservarAhora(e: Evento, c: CuentaAutorizada, tipo: TipoReserva, ahora: Date): ResultadoReserva {
    const clave = claveReservaMemoria(e.id, c.sub);
    if (this.reservas.has(clave)) return { ok: false, causa: 'DUPLICADA' };
    const actual = this.eventos.get(e.id);
    const campo = CAMPO_CONTADOR[tipo];
    if (!actual || actual[campo] >= capacidadDeBolsa(e, tipo) || actual.inicio.getTime() <= ahora.getTime()) {
      return { ok: false, causa: 'CONDICION_EVENTO' };
    }
    const reserva: Reserva = {
      eventoId: e.id,
      sub: c.sub,
      universidadEstudiante: c.universidad,
      universidadAnfitriona: e.universidadAnfitriona,
      tipo,
      creadaEn: new Date(ahora.getTime()),
      esDemo: false,
    };
    actual[campo] += 1;
    this.reservas.set(clave, reserva);
    return { ok: true, reserva: copia(reserva) };
  }
}
