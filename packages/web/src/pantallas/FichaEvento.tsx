// /eventos/:id: Ficha_Evento (Req. 7.5) con reserva y confirmación en la misma pantalla (Req. 10.3).
// - El Estado_Elegibilidad se muestra con texto e icono junto al botón (Req. 7.7, 14.7).
// - El botón se muestra a todo Estudiante, también con NO_PUEDE_RESERVAR, para que la API decida
//   (Req. 7.8); a un Organizador no se le muestra (Req. 7.9).
// - Tras un rechazo se muestra el motivo y se relee la ficha: elegibilidad y cupos (Req. 10.4).
// - Tras reservar o tras un rechazo con Motivo_Restriccion, la etiqueta refleja de inmediato lo que
//   respondió la API ("Ya reservaste" o el motivo), aunque falle la relectura. Mientras no llega la
//   ficha actualizada, los cupos anteriores se marcan como pendientes de actualizar (Req. 7.7, 10.4).
// - El Enlace_Acceso aparece solo si la API lo envía (Req. 7.10).
// - La ficha tiene URL propia, se abre directamente y se puede copiar con "Copiar enlace" (Req. 7.11).
import { Fragment, useCallback, useEffect, useId, useRef, useState } from 'react';
import { Link, useLocation, useParams } from 'react-router';
import { MOTIVOS, type Motivo } from '@pasate/core';
import type { ErrorCliente } from '../api/http';
import type { ElegibilidadApi, EventoApi, ReservaCreadaApi } from '../api/tipos';
import { Cargando } from '../componentes/Cargando';
import { CopiarEnlace } from '../componentes/CopiarEnlace';
import { EtiquetaElegibilidad } from '../componentes/EtiquetaElegibilidad';
import { LineaClub } from '../componentes/LineaClub';
import { Aviso, AvisoError, Boton, claseBoton, Icono } from '../ui';
import { cuposVisibles, fechaYHoras, TEXTO_MODALIDAD, textoPolitica, textoSede } from '../formato';
import { useCuenta, useServicios, useSesion } from '../sesion/Sesion';

const esMotivo = (codigo: string): codigo is Motivo => (MOTIVOS as readonly string[]).includes(codigo);

/**
 * Estado_Elegibilidad que se deduce de la respuesta del POST, sin esperar a releer la ficha:
 * un 201 → YA_RESERVADO; un rechazo con Motivo_Restriccion → ese motivo con el texto de la API.
 * Otros errores (503, 500, sin conexión) no dicen nada nuevo sobre la elegibilidad → `null`.
 */
function elegibilidadTrasReservar(res: { ok: true; datos: ReservaCreadaApi } | { ok: false; error: ErrorCliente }): ElegibilidadApi | null {
  if (res.ok) return { estado: 'YA_RESERVADO', tipo: res.datos.reserva.tipo, disponibles: null };
  const { codigo, mensaje } = res.error;
  if (codigo === 'YA_RESERVADO') return { estado: 'YA_RESERVADO', disponibles: null };
  if (esMotivo(codigo)) return { estado: 'NO_PUEDE_RESERVAR', motivo: codigo, texto: mensaje, disponibles: null };
  return null;
}

export function FichaEvento() {
  const { id = '' } = useParams();
  // `PublicarEvento` navega aquí con `state.publicado` para confirmar la publicación en pantalla (Req. 14.6).
  const publicado = (useLocation().state as { publicado?: boolean } | null)?.publicado === true;
  const { api } = useServicios();
  const cuenta = useCuenta();
  const { reservasRecientes } = useSesion();
  /** Última ficha válida recibida; se conserva aunque falle una recarga posterior. */
  const [ficha, setFicha] = useState<EventoApi | null>(null);
  /** Error de la carga inicial (sin ficha que mostrar). */
  const [errorCarga, setErrorCarga] = useState<ErrorCliente | null>(null);
  /** Error al recargar una ficha ya mostrada (p. ej. tras reservar). */
  const [errorActualizacion, setErrorActualizacion] = useState<ErrorCliente | null>(null);
  const [reservando, setReservando] = useState(false);
  const [confirmacion, setConfirmacion] = useState<ReservaCreadaApi | null>(null);
  const [errorReserva, setErrorReserva] = useState<ErrorCliente | null>(null);
  /** Elegibilidad deducida del último POST; manda sobre la de `ficha` hasta que llega una ficha nueva. */
  const [elegibilidadLocal, setElegibilidadLocal] = useState<ElegibilidadApi | null>(null);
  /** Tras un POST, los cupos de `ficha` pueden estar desactualizados hasta releerla con éxito. */
  const [cuposPendientes, setCuposPendientes] = useState(false);
  /** Solo se aplica la respuesta de la última lectura pedida. */
  const ultimaLectura = useRef(0);
  const idElegibilidad = useId();
  const idErrorReserva = useId();

  const cargar = useCallback(async () => {
    const mia = ++ultimaLectura.current;
    setErrorCarga(null);
    const res = await api.obtenerEvento(id);
    if (mia !== ultimaLectura.current) return;
    if (res.ok) setFicha(res.datos.evento);
    else setErrorCarga(res.error);
  }, [api, id]);

  // Relee solo la ficha (elegibilidad y cupos). Si falla, la ficha, la confirmación, el motivo
  // del rechazo y la elegibilidad deducida del POST siguen visibles; los cupos, como pendientes.
  const actualizar = useCallback(async () => {
    const mia = ++ultimaLectura.current;
    const res = await api.obtenerEvento(id);
    if (mia !== ultimaLectura.current) return;
    if (res.ok) {
      setFicha(res.datos.evento);
      setElegibilidadLocal(null);
      setCuposPendientes(false);
      setErrorActualizacion(null);
    } else {
      setErrorActualizacion(res.error);
    }
  }, [api, id]);

  useEffect(() => {
    setFicha(null);
    setErrorActualizacion(null);
    setConfirmacion(null);
    setErrorReserva(null);
    setElegibilidadLocal(null);
    setCuposPendientes(false);
    void cargar();
  }, [cargar]);

  async function reservar() {
    setReservando(true);
    setErrorReserva(null);
    const res = await api.reservar(id);
    setReservando(false);
    if (res.ok) {
      setConfirmacion(res.datos);
      // Mis reservas la buscará aunque el índice aún no la refleje (revisión 3.11).
      reservasRecientes.recordar(res.datos.reserva.eventoId);
    } else {
      setErrorReserva(res.error);
    }
    const deducida = elegibilidadTrasReservar(res);
    if (deducida) setElegibilidadLocal(deducida);
    setCuposPendientes(true);
    // Tras reservar o tras un rechazo, la ficha refleja la elegibilidad y los cupos actuales (Req. 10.4).
    void actualizar();
  }

  if (ficha === null) {
    if (errorCarga === null) return <Cargando texto="Cargando evento…" />;
    if (errorCarga.estado === 404) {
      return (
        <div>
          <AvisoError mensaje="Este evento no existe." />
          <Link to="/catalogo" className={claseBoton('secundario')}>
            Volver al catálogo
          </Link>
        </div>
      );
    }
    return <AvisoError mensaje={errorCarga.mensaje} alReintentar={() => void cargar()} />;
  }

  const e = ficha;
  const elegibilidad = elegibilidadLocal ?? e.elegibilidad;
  return (
    <article className="ficha">
      <Link to="/catalogo" className="ficha-volver">
        ← Volver al catálogo
      </Link>
      {publicado && (
        <Aviso tono="exito" titulo="¡Evento publicado!">
          <p>Ya aparece en el catálogo de las tres universidades. Puedes verlo como lo ven los estudiantes.</p>
        </Aviso>
      )}
      <header className="ficha-cabecera">
        <LineaClub evento={e} />
        <h1>{e.titulo}</h1>
        <p className="ficha-cuando">
          <Icono nombre="catalogo" tamano={20} /> {fechaYHoras(e.inicio, e.fin)} (hora de Guayaquil)
        </p>
      </header>

      <div className="acciones ficha-reserva">
        <EtiquetaElegibilidad elegibilidad={elegibilidad} id={idElegibilidad} destacada />
        {cuenta.rol === 'ESTUDIANTE' && !confirmacion && (
          <Boton
            bloque
            cargando={reservando}
            onClick={() => void reservar()}
            disabled={elegibilidad.estado === 'YA_RESERVADO'}
            aria-describedby={errorReserva ? `${idElegibilidad} ${idErrorReserva}` : idElegibilidad}
          >
            {reservando ? 'Reservando…' : 'Reservar'}
          </Boton>
        )}
        {errorReserva && <AvisoError id={idErrorReserva} mensaje={errorReserva.mensaje} />}
      </div>

      {confirmacion && (
        <Aviso tono="exito" titulo="¡Reserva confirmada!">
          <p>Tu cupo en «{confirmacion.evento.titulo}» está reservado.</p>
          <dl className="datos">
            {confirmacion.sede && (
              <>
                <dt>Sede</dt>
                <dd>{textoSede(confirmacion.sede)}</dd>
              </>
            )}
            {confirmacion.instrucciones !== '' && (
              <>
                <dt>Instrucciones para visitantes</dt>
                <dd className="texto-largo">{confirmacion.instrucciones}</dd>
              </>
            )}
            {confirmacion.enlaceAcceso && (
              <>
                <dt>Enlace de acceso</dt>
                <dd>
                  <a className="enlace-tactil" href={confirmacion.enlaceAcceso} target="_blank" rel="noopener noreferrer">
                    {confirmacion.enlaceAcceso}
                  </a>
                </dd>
              </>
            )}
          </dl>
          <div className="aviso-acciones">
            <Link to="/mis-reservas" className={claseBoton('secundario')}>
              Ver mis reservas
            </Link>
          </div>
        </Aviso>
      )}

      {errorActualizacion && (
        <AvisoError
          mensaje={`No pudimos actualizar los cupos disponibles; los datos pueden estar desactualizados. ${errorActualizacion.mensaje}`}
          alReintentar={() => void actualizar()}
        />
      )}

      <p className="ficha-descripcion">{e.descripcion}</p>

      <h2>Detalles</h2>
      <dl className="datos">
        <dt>Facilitador</dt>
        <dd>
          {e.facilitador.nombre}
          {e.facilitador.resena !== '' && <span className="resena">{e.facilitador.resena}</span>}
        </dd>
        <dt>Modalidad</dt>
        <dd>{TEXTO_MODALIDAD[e.modalidad]}</dd>
        {e.sede && (
          <>
            <dt>Sede</dt>
            <dd>{textoSede(e.sede)}</dd>
          </>
        )}
        {e.enlaceAcceso && (
          <>
            <dt>Enlace de acceso</dt>
            <dd>
              <a className="enlace-tactil" href={e.enlaceAcceso} target="_blank" rel="noopener noreferrer">
                {e.enlaceAcceso}
              </a>
            </dd>
          </>
        )}
        {e.instrucciones !== '' && (
          <>
            <dt>Instrucciones para visitantes</dt>
            <dd className="texto-largo">{e.instrucciones}</dd>
          </>
        )}
        <dt>Inscripción</dt>
        <dd>{textoPolitica(e)}</dd>
        {e.politica === 'INVITADAS' && (
          <>
            <dt>Universidades invitadas</dt>
            <dd>{e.invitadas.join(', ')}</dd>
          </>
        )}
        <dt>Aforo</dt>
        <dd>{e.aforo}</dd>
        {cuposVisibles(e).map((b) => (
          <Fragment key={b.etiqueta}>
            <dt>{b.etiqueta}</dt>
            {cuposPendientes ? (
              <dd className="pendiente">Pendiente de actualizar</dd>
            ) : (
              <dd>
                <strong>{b.disponibles}</strong>
                {b.detalle && ` ${b.detalle}`}
              </dd>
            )}
          </Fragment>
        ))}
      </dl>

      <CopiarEnlace ruta={`/eventos/${encodeURIComponent(e.id)}`} />
    </article>
  );
}
