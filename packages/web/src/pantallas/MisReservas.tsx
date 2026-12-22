// /mis-reservas: Mis_Reservas del Estudiante (Req. 10.1) desde `GET /yo/reservas`, que devuelve
// solo las Reservas de la Sesion (Req. 10.2). Cada reserva muestra cómo llegar (Sede,
// Instrucciones_Visitantes, Enlace_Acceso si la API lo envía) y el estado de Asistencia.
// Fechas en Zona_Horaria_Guayaquil (Req. 15.4).
//
// `GET /yo/reservas` lee un índice eventualmente consistente: una reserva recién confirmada en la
// ficha puede tardar en aparecer. Si falta alguna de las reservas recientes de la Sesion, se
// reconsulta tras ESPERAS_RECONSULTA_MS y, si sigue faltando, se avisa con un botón "Actualizar"
// en lugar de mostrar un estado vacío definitivo.
import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import type { Resultado } from '../api/http';
import type { MiReservaApi } from '../api/tipos';
import { Cargando } from '../componentes/Cargando';
import { AvisoError } from '../ui';
import { fechaYHoras, nombreClub, TEXTO_MODALIDAD, textoSede } from '../formato';
import { esperarConTemporizador, useServicios, useSesion } from '../sesion/Sesion';

/** Esperas antes de cada reconsulta cuando falta una reserva reciente (3 reconsultas como máximo). */
export const ESPERAS_RECONSULTA_MS: readonly number[] = [500, 1000, 2000];

type ResultadoReservas = Resultado<{ reservas: MiReservaApi[] }>;

/** Reservas recientes que la respuesta aún no incluye. */
function faltantes(r: ResultadoReservas, recientes: string[]): string[] {
  if (!r.ok) return [];
  const presentes = new Set(r.datos.reservas.map((x) => x.eventoId));
  return recientes.filter((id) => !presentes.has(id));
}

export function MisReservas() {
  const { api, esperar = esperarConTemporizador } = useServicios();
  const { reservasRecientes } = useSesion();
  const [r, setR] = useState<ResultadoReservas | null>(null);
  /** Alguna reserva reciente sigue sin aparecer tras las reconsultas. */
  const [desfase, setDesfase] = useState(false);
  /** Solo se aplica el resultado de la última carga (p. ej. si se pulsa "Actualizar" dos veces). */
  const ultimaCarga = useRef(0);

  const cargar = useCallback(async () => {
    const mia = ++ultimaCarga.current;
    setR(null);
    setDesfase(false);
    let res = await api.listarMisReservas();
    for (const ms of ESPERAS_RECONSULTA_MS) {
      if (faltantes(res, reservasRecientes.pendientes()).length === 0) break;
      await esperar(ms);
      if (mia !== ultimaCarga.current) return;
      res = await api.listarMisReservas();
    }
    if (mia !== ultimaCarga.current) return;
    if (res.ok) {
      reservasRecientes.olvidar(res.datos.reservas.map((x) => x.eventoId));
      setDesfase(faltantes(res, reservasRecientes.pendientes()).length > 0);
    }
    setR(res);
  }, [api, esperar, reservasRecientes]);

  useEffect(() => {
    void cargar();
    // Al salir de la pantalla se descarta cualquier reconsulta en curso.
    return () => {
      ultimaCarga.current++;
    };
  }, [cargar]);

  return (
    <section>
      <h1>Mis reservas</h1>
      {r === null && <Cargando texto="Cargando tus reservas…" />}
      {r && !r.ok && <AvisoError mensaje={r.error.mensaje} alReintentar={() => void cargar()} />}
      {r?.ok && desfase && (
        <div className="aviso" role="status">
          <p>Tu reserva reciente puede tardar unos segundos en aparecer.</p>
          <button type="button" onClick={() => void cargar()}>
            Actualizar
          </button>
        </div>
      )}
      {r?.ok && !desfase && r.datos.reservas.length === 0 && (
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
