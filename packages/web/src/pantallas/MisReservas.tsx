// /mis-reservas: Mis_Reservas del Estudiante (Req. 10.1) desde `GET /yo/reservas`, que devuelve
// solo las Reservas de la Sesion (Req. 10.2). Cada reserva muestra cómo llegar (Sede,
// Instrucciones_Visitantes, Enlace_Acceso si la API lo envía) y el estado de Asistencia.
// Fechas en Zona_Horaria_Guayaquil (Req. 15.4).
import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router';
import type { Resultado } from '../api/http';
import type { MiReservaApi } from '../api/tipos';
import { AvisoError, Cargando } from '../componentes/Rutas';
import { fechaYHoras, nombreClub, TEXTO_MODALIDAD, textoSede } from '../formato';
import { useServicios } from '../sesion/Sesion';

export function MisReservas() {
  const { api } = useServicios();
  const [r, setR] = useState<Resultado<{ reservas: MiReservaApi[] }> | null>(null);

  const cargar = useCallback(async () => {
    setR(null);
    setR(await api.listarMisReservas());
  }, [api]);

  useEffect(() => {
    void cargar();
  }, [cargar]);

  return (
    <section>
      <h1>Mis reservas</h1>
      {r === null && <Cargando texto="Cargando tus reservas…" />}
      {r && !r.ok && <AvisoError mensaje={r.error.mensaje} alReintentar={() => void cargar()} />}
      {r?.ok && r.datos.reservas.length === 0 && (
        <div className="aviso">
          <p>Aún no tienes reservas.</p>
          <Link to="/catalogo">Explorar el catálogo</Link>
        </div>
      )}
      {r?.ok && r.datos.reservas.length > 0 && (
        <ul className="lista-tarjetas">
          {r.datos.reservas.map((reserva) => (
            <TarjetaReserva key={reserva.eventoId} reserva={reserva} />
          ))}
        </ul>
      )}
    </section>
  );
}

function TarjetaReserva({ reserva: x }: { reserva: MiReservaApi }) {
  return (
    <li className="tarjeta">
      <h2>
        <Link to={`/eventos/${encodeURIComponent(x.eventoId)}`}>{x.titulo}</Link>
        {x.esDemo && <span className="insignia">Demo</span>}
      </h2>
      <p className="meta">
        {x.universidadAnfitriona} · {nombreClub(x)}
      </p>
      <dl className="datos">
        <dt>Fecha y hora</dt>
        <dd>{fechaYHoras(x.inicio, x.fin)} (hora de Guayaquil)</dd>
        <dt>Modalidad</dt>
        <dd>{TEXTO_MODALIDAD[x.modalidad]}</dd>
        {x.sede && (
          <>
            <dt>Sede</dt>
            <dd>{textoSede(x.sede)}</dd>
          </>
        )}
        {x.instrucciones !== '' && (
          <>
            <dt>Instrucciones para visitantes</dt>
            <dd className="texto-largo">{x.instrucciones}</dd>
          </>
        )}
        {x.enlaceAcceso && (
          <>
            <dt>Enlace de acceso</dt>
            <dd>
              <a href={x.enlaceAcceso} target="_blank" rel="noopener noreferrer">
                {x.enlaceAcceso}
              </a>
            </dd>
          </>
        )}
        <dt>Asistencia</dt>
        <dd>{x.asistencia ? 'Asistencia registrada' : 'Pendiente'}</dd>
      </dl>
    </li>
  );
}
