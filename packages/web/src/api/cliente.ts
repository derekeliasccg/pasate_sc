// Cliente HTTP de la Pasate_API: agrega `Authorization: Bearer`, interpreta Respuesta_Error y
// avisa a los suscriptores cuando la API responde 401 (la Sesion se limpia y se vuelve a /ingresar).
// Si el token no se pudo leer por un fallo temporal, devuelve SIN_CONEXION sin llamar a la API.
import type { CambiosPerfil, Universidad } from '@pasate/core';
import type { ClienteAuth } from '../auth/tipos';
import { errorSinConexion, fetchGlobal, pedirJson, type FuncionFetch, type Resultado } from './http';
import type {
  CuentaApi,
  EventoApi,
  MarcaAsistenciaApi,
  MiReservaApi,
  MisEventosClubApi,
  ReservaCreadaApi,
  ReservasDeEventoApi,
} from './tipos';

export interface ClienteApi {
  pedir<T>(metodo: 'GET' | 'POST' | 'PUT', ruta: string, cuerpo?: unknown): Promise<Resultado<T>>;
  obtenerYo(): Promise<Resultado<CuentaApi>>;
  /** Cambios del Perfil_Usuario propio (`PUT /yo/perfil`, Req. 3.5); devuelve la Cuenta actualizada. */
  guardarPerfil(cambios: CambiosPerfil): Promise<Resultado<CuentaApi>>;
  /** Catálogo; con `universidad`, solo los eventos de esa Universidad_Anfitriona (Req. 7.4). */
  listarEventos(universidad?: Universidad): Promise<Resultado<{ eventos: EventoApi[] }>>;
  obtenerEvento(id: string): Promise<Resultado<{ evento: EventoApi }>>;
  publicarEvento(datos: unknown): Promise<Resultado<{ evento: EventoApi }>>;
  reservar(eventoId: string): Promise<Resultado<ReservaCreadaApi>>;
  listarMisReservas(): Promise<Resultado<{ reservas: MiReservaApi[] }>>;
  /** Mis eventos del Organizador: próximos, pasados y resumen del club (Req. 11.1, 12.8). */
  listarEventosDelClub(): Promise<Resultado<MisEventosClubApi>>;
  /** Reservas y conteos de un evento del club de la Sesion (Req. 11.2, 12.1–12.7). */
  obtenerReservasDeEvento(eventoId: string): Promise<Resultado<ReservasDeEventoApi>>;
  /** Marca idempotente de Asistencia, sin cuerpo (Req. 11.5, 11.6). */
  marcarAsistencia(eventoId: string, reservaId: string): Promise<Resultado<MarcaAsistenciaApi>>;
  /** Registra una función que se llama ante cualquier 401. Devuelve la función para anular el registro. */
  alNoAutenticado(fn: () => void): () => void;
}

export interface OpcionesClienteApi {
  baseUrl: string;
  auth: Pick<ClienteAuth, 'obtenerTokenAcceso'>;
  fetch?: FuncionFetch;
}

export function crearClienteApi({ baseUrl, auth, fetch = fetchGlobal }: OpcionesClienteApi): ClienteApi {
  const oyentes = new Set<() => void>();

  async function pedir<T>(metodo: 'GET' | 'POST' | 'PUT', ruta: string, cuerpo?: unknown): Promise<Resultado<T>> {
    const headers: Record<string, string> = { Accept: 'application/json' };
    let token: string | null;
    try {
      token = await auth.obtenerTokenAcceso();
    } catch {
      // ErrorSesionTemporal (revisión 9.6): no se envía la solicitud sin token, porque el 401
      // cerraría una sesión que puede seguir siendo válida. La pantalla ofrece reintentar.
      return { ok: false, error: errorSinConexion() };
    }
    if (token) headers.Authorization = `Bearer ${token}`;
    const init: RequestInit = { method: metodo, headers };
    if (cuerpo !== undefined) {
      headers['Content-Type'] = 'application/json';
      init.body = JSON.stringify(cuerpo);
    }
    const r = await pedirJson<T>(fetch, `${baseUrl}${ruta}`, init);
    if (!r.ok && r.error.estado === 401) for (const fn of [...oyentes]) fn();
    return r;
  }

  const id = (valor: string) => encodeURIComponent(valor);

  return {
    pedir,
    obtenerYo: () => pedir<CuentaApi>('GET', '/yo'),
    guardarPerfil: (cambios) => pedir<CuentaApi>('PUT', '/yo/perfil', cambios),
    listarEventos: (universidad) =>
      pedir<{ eventos: EventoApi[] }>('GET', universidad ? `/eventos?universidad=${encodeURIComponent(universidad)}` : '/eventos'),
    obtenerEvento: (eventoId) => pedir<{ evento: EventoApi }>('GET', `/eventos/${id(eventoId)}`),
    publicarEvento: (datos) => pedir<{ evento: EventoApi }>('POST', '/eventos', datos),
    reservar: (eventoId) => pedir<ReservaCreadaApi>('POST', `/eventos/${id(eventoId)}/reservas`),
    listarMisReservas: () => pedir<{ reservas: MiReservaApi[] }>('GET', '/yo/reservas'),
    listarEventosDelClub: () => pedir<MisEventosClubApi>('GET', '/club/eventos'),
    obtenerReservasDeEvento: (eventoId) => pedir<ReservasDeEventoApi>('GET', `/club/eventos/${id(eventoId)}/reservas`),
    marcarAsistencia: (eventoId, reservaId) =>
      pedir<MarcaAsistenciaApi>('PUT', `/club/eventos/${id(eventoId)}/reservas/${id(reservaId)}/asistencia`),
    alNoAutenticado(fn) {
      oyentes.add(fn);
      return () => oyentes.delete(fn);
    },
  };
}
