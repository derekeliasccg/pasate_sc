// /eventos/:id: Ficha_Evento (Req. 7.5) con reserva y confirmación en la misma pantalla (Req. 10.3).
// - El Estado_Elegibilidad se muestra con texto e icono junto al botón (Req. 7.7, 14.7).
// - El botón se muestra a todo Estudiante, también con NO_PUEDE_RESERVAR, para que la API decida
//   (Req. 7.8); a un Organizador no se le muestra (Req. 7.9).
// - Tras un rechazo se muestra el motivo y se relee la ficha: elegibilidad y cupos (Req. 10.4).
// - El Enlace_Acceso aparece solo si la API lo envía (Req. 7.10).
// - La ficha tiene URL propia, se abre directamente y se puede copiar con "Copiar enlace" (Req. 7.11).
import { Fragment, useCallback, useEffect, useId, useState } from 'react';
import { useParams } from 'react-router';
import type { ErrorCliente } from '../api/http';
import type { EventoApi, ReservaCreadaApi } from '../api/tipos';
import { CopiarEnlace } from '../componentes/CopiarEnlace';
import { EtiquetaElegibilidad } from '../componentes/EtiquetaElegibilidad';
import { AvisoError, Cargando } from '../componentes/Rutas';
import { cuposVisibles, fechaYHoras, nombreClub, TEXTO_MODALIDAD, textoPolitica, textoSede } from '../formato';
import { useCuenta, useServicios } from '../sesion/Sesion';

export function FichaEvento() {
  const { id = '' } = useParams();
  const { api } = useServicios();
  const cuenta = useCuenta();
  /** Última ficha válida recibida; se conserva aunque falle una recarga posterior. */
  const [ficha, setFicha] = useState<EventoApi | null>(null);
  /** Error de la carga inicial (sin ficha que mostrar). */
  const [errorCarga, setErrorCarga] = useState<ErrorCliente | null>(null);
  /** Error al recargar una ficha ya mostrada (p. ej. tras reservar). */
  const [errorActualizacion, setErrorActualizacion] = useState<ErrorCliente | null>(null);
  const [reservando, setReservando] = useState(false);
  const [confirmacion, setConfirmacion] = useState<ReservaCreadaApi | null>(null);
  const [errorReserva, setErrorReserva] = useState<ErrorCliente | null>(null);
  const idElegibilidad = useId();
  const idErrorReserva = useId();

  const cargar = useCallback(async () => {
    setErrorCarga(null);
    const res = await api.obtenerEvento(id);
    if (res.ok) setFicha(res.datos.evento);
    else setErrorCarga(res.error);
  }, [api, id]);

  // Relee solo la ficha (elegibilidad y cupos). Si falla, la ficha, la confirmación y el motivo
  // del rechazo siguen visibles.
  const actualizar = useCallback(async () => {
    const res = await api.obtenerEvento(id);
    if (res.ok) {
      setFicha(res.datos.evento);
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
    void cargar();
  }, [cargar]);

  async function reservar() {
    setReservando(true);
    setErrorReserva(null);
    const res = await api.reservar(id);
    setReservando(false);
    if (res.ok) {
      setConfirmacion(res.datos);
    } else {
      setErrorReserva(res.error);
    }
    // Tras reservar o tras un rechazo, la ficha refleja la elegibilidad y los cupos actuales (Req. 10.4).
    void actualizar();
  }

  if (ficha === null) {
    if (errorCarga === null) return <Cargando texto="Cargando evento…" />;
    if (errorCarga.estado === 404) return <AvisoError mensaje="Este evento no existe." />;
    return <AvisoError mensaje={errorCarga.mensaje} alReintentar={() => void cargar()} />;
  }

  const e = ficha;
  return (
    <article className="ficha">
      <h1>
        {e.titulo}
        {e.esDemo && <span className="insignia">Demo</span>}
      </h1>
      <p className="meta">
        {e.universidadAnfitriona} · {nombreClub(e)}
      </p>
      <CopiarEnlace ruta={`/eventos/${encodeURIComponent(e.id)}`} />
      <p>{e.descripcion}</p>

      <dl className="datos">
        <dt>Facilitador</dt>
        <dd>
          {e.facilitador.nombre}
          {e.facilitador.resena !== '' && <span className="resena">{e.facilitador.resena}</span>}
        </dd>
        <dt>Fecha y hora</dt>
        <dd>{fechaYHoras(e.inicio, e.fin)} (hora de Guayaquil)</dd>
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
              <a href={e.enlaceAcceso} target="_blank" rel="noopener noreferrer">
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
            <dd>
              <strong>{b.disponibles}</strong>
              {b.detalle && ` ${b.detalle}`}
            </dd>
          </Fragment>
        ))}
      </dl>

      {errorActualizacion && (
        <AvisoError
          mensaje={`No pudimos actualizar los cupos disponibles; los datos pueden estar desactualizados. ${errorActualizacion.mensaje}`}
          alReintentar={() => void actualizar()}
        />
      )}

      <div className="acciones">
        <EtiquetaElegibilidad elegibilidad={e.elegibilidad} id={idElegibilidad} />
        {cuenta.rol === 'ESTUDIANTE' && !confirmacion && (
          <button
            type="button"
            onClick={() => void reservar()}
            disabled={reservando || e.elegibilidad.estado === 'YA_RESERVADO'}
            aria-describedby={errorReserva ? `${idElegibilidad} ${idErrorReserva}` : idElegibilidad}
          >
            {reservando ? 'Reservando…' : 'Reservar'}
          </button>
        )}
        {errorReserva && (
          <p id={idErrorReserva} className="aviso aviso-error" role="alert">
            {errorReserva.mensaje}
          </p>
        )}
      </div>

      {confirmacion && (
        <section className="aviso aviso-exito" role="status" aria-labelledby="titulo-confirmacion">
          <h2 id="titulo-confirmacion">¡Reserva confirmada!</h2>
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
                  <a href={confirmacion.enlaceAcceso} target="_blank" rel="noopener noreferrer">
                    {confirmacion.enlaceAcceso}
                  </a>
                </dd>
              </>
            )}
          </dl>
        </section>
      )}
    </article>
  );
}
