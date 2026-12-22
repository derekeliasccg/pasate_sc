// Guardas de ruta. Sin Sesion solo son accesibles /ingresar y /registro (Req. 7.1); la ruta pedida viaja en
// `/ingresar?destino=` para volver a ella tras el inicio de sesión (Req. 7.12).
import type { ReactNode } from 'react';
import { Link, Navigate, Outlet, useLocation } from 'react-router';
import type { Rol } from '@pasate/core';
import { useCuenta, useSesion } from '../sesion/Sesion';
import { Insignia, Logo } from '../ui';
import { Navegacion } from './Navegacion';

export function Cargando({ texto = 'Cargando…' }: { texto?: string }) {
  return (
    <p className="cargando" role="status">
      {texto}
    </p>
  );
}

export function AvisoError({ mensaje, alReintentar }: { mensaje: string; alReintentar?: () => void }) {
  return (
    <div className="aviso aviso-error" role="alert">
      <p>{mensaje}</p>
      {alReintentar && (
        <button type="button" onClick={alReintentar}>
          Reintentar
        </button>
      )}
    </div>
  );
}

/** `/ingresar` con la ruta pedida codificada en `destino`; la raíz no necesita destino. */
function rutaIngresar(destino: string): string {
  return destino === '/' ? '/ingresar' : `/ingresar?destino=${encodeURIComponent(destino)}`;
}

/** Exige una Sesion activa y monta el marco común (cabecera y menú por Rol). */
export function RutaProtegida() {
  const { estado, recargar } = useSesion();
  const { pathname, search } = useLocation();
  if (estado.tipo === 'cargando') return <Cargando texto="Cargando tu sesión…" />;
  if (estado.tipo === 'anonima') return <Navigate to={rutaIngresar(`${pathname}${search}`)} replace />;
  if (estado.tipo === 'error') {
    return (
      <main className="contenedor">
        <AvisoError mensaje={estado.error.mensaje} alReintentar={() => void recargar()} />
      </main>
    );
  }
  return <Marco />;
}

/**
 * Aviso tras un registro con Cognito cuyo `PUT /yo/perfil` falló: la Cuenta existe y la Sesion
 * está activa, así que no se bloquea el ingreso; carrera y semestre se completan en Mi perfil.
 */
function AvisoPerfilPendiente() {
  const { perfilPendiente, descartarPerfilPendiente } = useSesion();
  if (!perfilPendiente) return null;
  return (
    <div className="aviso" role="status">
      <p>Tu cuenta quedó creada, pero no pudimos guardar tu carrera y semestre. Puedes completarlos más tarde en Mi perfil.</p>
      <Link to="/perfil">Ir a Mi perfil</Link>{' '}
      <button type="button" className="boton-secundario" onClick={descartarPerfilPendiente}>
        Entendido
      </button>
    </div>
  );
}

function Marco() {
  const cuenta = useCuenta();
  const { cerrarSesion } = useSesion();
  return (
    <>
      <header className="cabecera">
        <div className="contenedor cabecera-fila">
          <span className="marca">
            <Logo />
            <Insignia />
          </span>
          <span className="usuario">
            {cuenta.nombre} · {cuenta.universidad}
          </span>
          <button type="button" className="boton-secundario" onClick={() => void cerrarSesion()}>
            Cerrar sesión
          </button>
        </div>
        <div className="contenedor">
          <Navegacion rol={cuenta.rol} />
        </div>
      </header>
      <main className="contenedor">
        <AvisoPerfilPendiente />
        <Outlet />
      </main>
    </>
  );
}

/** Muestra la pantalla solo al Rol indicado; al resto, un aviso con enlace al Catálogo. */
export function SoloRol({ rol, children }: { rol: Rol; children: ReactNode }) {
  const cuenta = useCuenta();
  if (cuenta.rol === rol) return <>{children}</>;
  return (
    <section className="aviso" role="alert">
      <h1>Acceso no permitido</h1>
      <p>Esta pantalla no está disponible para tu cuenta.</p>
      <Link to="/catalogo">Ir al catálogo</Link>
    </section>
  );
}

export function Proximamente({ titulo }: { titulo: string }) {
  return (
    <section>
      <h1>{titulo}</h1>
      <p>Próximamente.</p>
    </section>
  );
}

export function NoEncontrada() {
  return (
    <section>
      <h1>Página no encontrada</h1>
      <Link to="/catalogo">Ir al catálogo</Link>
    </section>
  );
}
