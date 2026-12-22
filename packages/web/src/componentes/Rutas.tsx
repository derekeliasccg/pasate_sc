// Guardas de ruta y marco de la interfaz. Sin Sesion solo son accesibles /ingresar y /registro (Req. 7.1);
// la ruta pedida viaja en `/ingresar?destino=` para volver a ella tras el inicio de sesión (Req. 7.12).
import type { ReactNode } from 'react';
import { Link, Navigate, Outlet, useLocation } from 'react-router';
import type { Rol } from '@pasate/core';
import { useCuenta, useSesion } from '../sesion/Sesion';
import { AvatarIniciales, Aviso, AvisoError, Boton, claseBoton, EstadoVacio, EtiquetaUniversidad, Insignia, Logo } from '../ui';
import { Cargando } from './Cargando';
import { INICIO_POR_ROL, Navegacion } from './Navegacion';

/** `/ingresar` con la ruta pedida codificada en `destino`; la raíz no necesita destino. */
function rutaIngresar(destino: string): string {
  return destino === '/' ? '/ingresar' : `/ingresar?destino=${encodeURIComponent(destino)}`;
}

/** Exige una Sesion activa y monta el marco común (cabecera y menú por Rol). */
export function RutaProtegida() {
  const { estado, recargar } = useSesion();
  const { pathname, search } = useLocation();
  if (estado.tipo === 'cargando') {
    return (
      <main className="pagina pagina-simple">
        <Cargando texto="Cargando tu sesión…" />
      </main>
    );
  }
  if (estado.tipo === 'anonima') return <Navigate to={rutaIngresar(`${pathname}${search}`)} replace />;
  if (estado.tipo === 'error') {
    return (
      <main className="pagina pagina-simple">
        <Logo />
        <AvisoError mensaje={estado.error.mensaje} idSolicitud={estado.error.idSolicitud || undefined} alReintentar={() => void recargar()} />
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
    <Aviso tono="aviso" className="aviso-perfil-pendiente">
      <p>Tu cuenta quedó creada, pero no pudimos guardar tu carrera y semestre. Puedes completarlos más tarde en Mi perfil.</p>
      <div className="aviso-acciones">
        <Link to="/perfil" className={claseBoton('secundario')}>
          Ir a Mi perfil
        </Link>
        <Boton variante="fantasma" onClick={descartarPerfilPendiente}>
          Entendido
        </Boton>
      </div>
    </Aviso>
  );
}

function Marco() {
  const cuenta = useCuenta();
  const { cerrarSesion } = useSesion();
  const nombreCompleto = `${cuenta.nombre} ${cuenta.apellido}`.trim();
  return (
    <>
      <header className="cabecera">
        <div className="pagina cabecera-fila">
          <Link to="/catalogo" className="cabecera-marca">
            <Logo />
            <Insignia />
          </Link>
          <p className="cabecera-usuario">
            <AvatarIniciales nombre={nombreCompleto} universidad={cuenta.universidad} tamano="sm" decorativo />
            <span className="cabecera-nombre">{cuenta.nombre}</span>
            <EtiquetaUniversidad universidad={cuenta.universidad} />
          </p>
          <Boton variante="secundario" className="cabecera-salir" onClick={() => void cerrarSesion()}>
            Cerrar sesión
          </Boton>
        </div>
        <Navegacion rol={cuenta.rol} />
      </header>
      <main className="pagina pagina-principal ui-pagina-con-barra">
        <AvisoPerfilPendiente />
        <Outlet />
      </main>
    </>
  );
}

/**
 * Muestra la pantalla solo al Rol indicado; al resto, el aviso de acceso no permitido con el enlace
 * a la pantalla de inicio de su propia interfaz (Req. 1.10).
 */
export function SoloRol({ rol, children }: { rol: Rol; children: ReactNode }) {
  const cuenta = useCuenta();
  if (cuenta.rol === rol) return <>{children}</>;
  const inicio = INICIO_POR_ROL[cuenta.rol];
  const descripcion =
    rol === 'ORGANIZADOR'
      ? 'Esta pantalla es de la interfaz de organizadores y tu cuenta es de estudiante.'
      : 'Esta pantalla es de la interfaz de estudiantes y tu cuenta es de organizador.';
  return (
    <EstadoVacio nivel={1} icono="alerta" titulo="Acceso no permitido" descripcion={descripcion}>
      <Link to={inicio.ruta} className={claseBoton()}>
        {inicio.texto}
      </Link>
    </EstadoVacio>
  );
}

export function NoEncontrada() {
  const cuenta = useCuenta();
  const inicio = INICIO_POR_ROL[cuenta.rol];
  return (
    <EstadoVacio nivel={1} icono="vacio" titulo="Página no encontrada" descripcion="La dirección no existe o ya no está disponible.">
      <Link to={inicio.ruta} className={claseBoton()}>
        {inicio.texto}
      </Link>
    </EstadoVacio>
  );
}
