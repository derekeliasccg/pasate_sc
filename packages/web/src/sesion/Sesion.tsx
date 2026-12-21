// Servicios (identidad y API) y Sesion de la web.
// La interfaz se decide solo con el Rol que devuelve `GET /yo` (Req. 1.9): no se guarda
// ningún Rol en el navegador; cada carga de la app vuelve a preguntar a la API.
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { ClienteApi } from '../api/cliente';
import type { ErrorCliente, Resultado } from '../api/http';
import type { CuentaApi } from '../api/tipos';
import type { ClienteAuth } from '../auth/tipos';

export interface Servicios {
  auth: ClienteAuth;
  api: ClienteApi;
}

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

  const cargarCuenta = useCallback(async () => {
    const mia = ++version.current;
    const token = await auth.obtenerTokenAcceso();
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
    await auth.cerrarSesion();
    setEstado({ tipo: 'anonima' });
  }, [auth]);

  const valor = useMemo<ValorSesion>(
    () => ({ estado, iniciarSesion, cerrarSesion, recargar: cargarCuenta }),
    [estado, iniciarSesion, cerrarSesion, cargarCuenta],
  );

  return (
    <ContextoServicios.Provider value={servicios}>
      <ContextoSesion.Provider value={valor}>{children}</ContextoSesion.Provider>
    </ContextoServicios.Provider>
  );
}
