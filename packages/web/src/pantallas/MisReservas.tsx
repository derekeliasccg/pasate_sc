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
import { EsqueletoTarjetas } from '../componentes/EsqueletoTarjetas';
import { LineaClub } from '../componentes/LineaClub';
import { fechaYHoras, TEXTO_MODALIDAD, textoSede } from '../formato';
import { esperarConTemporizador, useServicios, useSesion } from '../sesion/Sesion';
import { Aviso, AvisoError, Boton, claseBoton, Etiqueta, EstadoVacio, Tarjeta } from '../ui';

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
      <p className="pantalla-lema">Aquí tienes cómo llegar a cada taller que reservaste.</p>
      {r === null && <EsqueletoTarjetas etiqueta="Cargando tus reservas…" cantidad={3} />}
      {r && !r.ok && <AvisoError mensaje={r.error.mensaje} alReintentar={() => void cargar()} />}
      {r?.ok && desfase && (
        <Aviso tono="aviso">
          <p>Tu reserva reciente puede tardar unos segundos en aparecer.</p>
          <div className="aviso-acciones">
            <Boton variante="secundario" onClick={() => void cargar()}>
              Actualizar
            </Boton>
          </div>
        </Aviso>
      )}
      {r?.ok && !desfase && r.datos.reservas.length === 0 && (
        <EstadoVacio icono="reservas" titulo="Aún no tienes reservas" descripcion="Cuando reserves un taller aparecerá aquí con su sede y sus instrucciones.">
          <Link to="/catalogo" className={claseBoton()}>
            Explorar el catálogo
          </Link>
        </EstadoVacio>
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
    <Tarjeta como="li" className="tarjeta-reserva">
      <LineaClub evento={x} />
      <h2 className="tarjeta-reserva-titulo">
        <Link to={`/eventos/${encodeURIComponent(x.eventoId)}`}>{x.titulo}</Link>
      </h2>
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
              <a className="enlace-tactil" href={x.enlaceAcceso} target="_blank" rel="noopener noreferrer">
                {x.enlaceAcceso}
              </a>
            </dd>
          </>
        )}
        <dt>Asistencia</dt>
        <dd>
          {x.asistencia ? (
            <Etiqueta tono="exito" icono="exito">
              Asistencia registrada
            </Etiqueta>
          ) : (
            <Etiqueta tono="neutra">Pendiente</Etiqueta>
          )}
        </dd>
      </dl>
    </Tarjeta>
  );
}
