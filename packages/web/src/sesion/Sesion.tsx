// Servicios (identidad y API) y Sesion de la web.
// La interfaz se decide solo con el Rol que devuelve `GET /yo` (Req. 1.9): no se guarda
// ningún Rol en el navegador; cada carga de la app vuelve a preguntar a la API.
// Solo "no hay sesión" o un 401 real de la API llevan a /ingresar; un fallo temporal al leer el
// token deja la Sesion en error con reintento y no borra los tokens.
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { ClienteApi } from '../api/cliente';
import { errorSinConexion, type ErrorCliente, type Resultado } from '../api/http';
import type { CuentaApi } from '../api/tipos';
import type { ClienteAuth } from '../auth/tipos';

export interface Servicios {
  auth: ClienteAuth;
  api: ClienteApi;
  /** Espera entre reconsultas (p. ej. de Mis reservas). Por defecto `setTimeout`; las pruebas inyectan una inmediata. */
  esperar?: (ms: number) => Promise<void>;
}

export const esperarConTemporizador = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

export type EstadoSesion =
  | { tipo: 'cargando' }
  | { tipo: 'anonima' }
  | { tipo: 'activa'; cuenta: CuentaApi }
  | { tipo: 'error'; error: ErrorCliente };

interface ValorSesion {
  estado: EstadoSesion;
  iniciarSesion(correo: string, contrasena: string): Promise<Resultado<void>>;
  cerrarSesion(): Promise<void>;
  recargar(): Promise<void>;
  /**
   * Reservas recién confirmadas (201) que Mis reservas aún debe ver: `GET /yo/reservas` lee un
   * índice eventualmente consistente y puede tardar en incluirlas. Solo en memoria (sin
   * localStorage ni sessionStorage); se vacía al cerrar sesión y ante un 401. Solo se puede
   * iniciar sesión desde un estado anónimo, al que se llega por esas dos vías o al cargar la app.
   */
  reservasRecientes: {
    recordar(eventoId: string): void;
    pendientes(): string[];
    olvidar(eventoIds: Iterable<string>): void;
  };
}

const ContextoServicios = createContext<Servicios | null>(null);
const ContextoSesion = createContext<ValorSesion | null>(null);

export function useServicios(): Servicios {
  const s = useContext(ContextoServicios);
  if (!s) throw new Error('useServicios debe usarse dentro de <ProveedorSesion>.');
  return s;
}

export function useSesion(): ValorSesion {
  const s = useContext(ContextoSesion);
  if (!s) throw new Error('useSesion debe usarse dentro de <ProveedorSesion>.');
  return s;
}

/** Cuenta de la Sesion activa. Solo para pantallas dentro de `<RutaProtegida>`. */
export function useCuenta(): CuentaApi {
  const { estado } = useSesion();
  if (estado.tipo !== 'activa') throw new Error('useCuenta requiere una Sesion activa.');
  return estado.cuenta;
}

export function ProveedorSesion({ servicios, children }: { servicios: Servicios; children: ReactNode }) {
  const { auth, api } = servicios;
  const [estado, setEstado] = useState<EstadoSesion>({ tipo: 'cargando' });
  // Evita que una respuesta tardía de /yo pise un estado más nuevo (por ejemplo, tras cerrar sesión).
  const version = useRef(0);
  // Ref y no estado: leerlas o cambiarlas no necesita volver a renderizar.
  const recientes = useRef(new Set<string>());
  const reservasRecientes = useMemo<ValorSesion['reservasRecientes']>(
    () => ({
      recordar: (id) => void recientes.current.add(id),
      pendientes: () => [...recientes.current],
      olvidar: (ids) => {
        for (const id of ids) recientes.current.delete(id);
      },
    }),
    [],
  );

  const cargarCuenta = useCallback(async () => {
    const mia = ++version.current;
    let token: string | null;
    try {
      token = await auth.obtenerTokenAcceso();
    } catch {
      // ErrorSesionTemporal (revisión 9.6): ni /ingresar ni cierre de sesión; las cookies se
      // conservan y <RutaProtegida> muestra el aviso con "Reintentar" (`recargar`).
      if (mia === version.current) setEstado({ tipo: 'error', error: errorSinConexion() });
      return;
    }
    if (!token) {
      if (mia === version.current) setEstado({ tipo: 'anonima' });
      return;
    }
    if (mia === version.current) setEstado({ tipo: 'cargando' });
    const r = await api.obtenerYo();
    if (mia !== version.current) return;
    if (r.ok) setEstado({ tipo: 'activa', cuenta: r.datos });
    else if (r.error.estado === 401) setEstado({ tipo: 'anonima' });
    else setEstado({ tipo: 'error', error: r.error });
  }, [auth, api]);

  useEffect(() => {
    void cargarCuenta();
  }, [cargarCuenta]);

  // Ante un 401 de cualquier pantalla: limpiar los tokens y volver a /ingresar.
  useEffect(
    () =>
      api.alNoAutenticado(() => {
        version.current++;
        recientes.current.clear();
        setEstado({ tipo: 'anonima' });
        void auth.cerrarSesion();
      }),
    [api, auth],
  );

  const iniciarSesion = useCallback(
    async (correo: string, contrasena: string) => {
      const r = await auth.iniciarSesion(correo, contrasena);
      if (r.ok) await cargarCuenta();
      return r;
    },
    [auth, cargarCuenta],
  );

  const cerrarSesion = useCallback(async () => {
    version.current++;
    recientes.current.clear();
    await auth.cerrarSesion();
    setEstado({ tipo: 'anonima' });
  }, [auth]);

  const valor = useMemo<ValorSesion>(
    () => ({ estado, iniciarSesion, cerrarSesion, recargar: cargarCuenta, reservasRecientes }),
    [estado, iniciarSesion, cerrarSesion, cargarCuenta, reservasRecientes],
  );

  return (
    <ContextoServicios.Provider value={servicios}>
      <ContextoSesion.Provider value={valor}>{children}</ContextoSesion.Provider>
    </ContextoServicios.Provider>
  );
}
