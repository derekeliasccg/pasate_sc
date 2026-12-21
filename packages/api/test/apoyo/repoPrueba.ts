// Repositorio en memoria mínimo para las pruebas HTTP de la app. No es el repositorio en
// memoria de la tarea 3.4: solo reproduce las condiciones de la transacción de reserva.
import {
  capacidadDeBolsa,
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
  ResultadoReserva,
} from '../../src/repositorio/tipos';

export class RepositorioPrueba implements Repositorio, RepositorioCredLocal {
  readonly cuentas = new Map<string, RegistroCuenta>();
  readonly clubes = new Map<string, Club>();
  readonly eventos = new Map<string, EventoConCupos>();
  readonly reservas = new Map<string, Reserva>();
  readonly credenciales = new Map<string, CredencialLocal>();

  async obtenerCredLocal(correo: string): Promise<CredencialLocal | null> {
    return this.credenciales.get(correo.trim().toLowerCase()) ?? null;
  }
  async obtenerCuenta(sub: string): Promise<RegistroCuenta | null> {
    return this.cuentas.get(sub) ?? null;
  }
  async obtenerClub(id: string): Promise<Club | null> {
    return this.clubes.get(id) ?? null;
  }
  async crearEvento(e: Evento): Promise<void> {
    if (this.eventos.has(e.id)) throw new Error('ConditionalCheckFailed');
    this.eventos.set(e.id, { ...e, reservasInternas: 0, reservasExternas: 0 });
  }
  async obtenerEvento(id: string): Promise<EventoConCupos | null> {
    const e = this.eventos.get(id);
    return e ? { ...e } : null;
  }
  async listarEventos(): Promise<EventoConCupos[]> {
    return [...this.eventos.values()].sort((a, b) => a.inicio.getTime() - b.inicio.getTime()).map((e) => ({ ...e }));
  }
  async reservar(e: Evento, c: CuentaAutorizada, tipo: TipoReserva, ahora: Date): Promise<ResultadoReserva> {
    const claveReserva = `${e.id}#${c.sub}`;
    if (this.reservas.has(claveReserva)) return { ok: false, causa: 'DUPLICADA' };
    const actual = this.eventos.get(e.id);
    const campo = tipo === 'INTERNA' ? 'reservasInternas' : 'reservasExternas';
    if (!actual || actual[campo] >= capacidadDeBolsa(e, tipo) || actual.inicio.getTime() <= ahora.getTime()) {
      return { ok: false, causa: 'CONDICION_EVENTO' };
    }
    const reserva: Reserva = {
      eventoId: e.id,
      sub: c.sub,
      universidadEstudiante: c.universidad,
      universidadAnfitriona: e.universidadAnfitriona,
      tipo,
      creadaEn: ahora,
      esDemo: false,
    };
    actual[campo] += 1;
    this.reservas.set(claveReserva, reserva);
    return { ok: true, reserva };
  }
}
