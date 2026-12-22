// /org/eventos: Mis eventos del Organizador (Req. 11.1) desde `GET /club/eventos`, que devuelve
// solo los Eventos del Club de la Sesion, separados en próximos y pasados, y el resumen del club
// con los totales externos, su desglose por Universidad y las internas aparte (Req. 12.8).
// Fechas en Zona_Horaria_Guayaquil (Req. 15.4).
import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { Link } from 'react-router';
import type { Universidad } from '@pasate/core';
import type { Resultado } from '../api/http';
import type { EventoClubConConteosApi, MisEventosClubApi } from '../api/tipos';
import { PanelConteos } from '../componentes/PanelConteos';
import { Cargando } from '../componentes/Cargando';
import { AvisoError } from '../ui';
import { fechaYHoras, TEXTO_MODALIDAD } from '../formato';
import { useCuenta, useServicios } from '../sesion/Sesion';

export function MisEventos() {
  const { api } = useServicios();
  const cuenta = useCuenta();
  const [r, setR] = useState<Resultado<MisEventosClubApi> | null>(null);
  /** Solo se aplica la respuesta de la última lectura pedida. */
  const ultimaLectura = useRef(0);

  const cargar = useCallback(async () => {
    const mia = ++ultimaLectura.current;
    setR(null);
    const res = await api.listarEventosDelClub();
    if (mia === ultimaLectura.current) setR(res);
  }, [api]);

  useEffect(() => {
    void cargar();
    return () => {
      ultimaLectura.current++;
    };
  }, [cargar]);

  return (
    <section>
      <h1>Mis eventos</h1>
      {r === null && <Cargando texto="Cargando los eventos de tu club…" />}
      {r && !r.ok && <AvisoError mensaje={r.error.mensaje} alReintentar={() => void cargar()} />}
      {r?.ok && <ContenidoMisEventos datos={r.datos} universidadCuenta={cuenta.universidad} />}
    </section>
  );
}

function ContenidoMisEventos({ datos, universidadCuenta }: { datos: MisEventosClubApi; universidadCuenta: Universidad }) {
  // Todos los eventos son del mismo club: su Universidad_Anfitriona es la del club.
  const universidad = (datos.proximos[0] ?? datos.pasados[0])?.universidadAnfitriona ?? universidadCuenta;
  const sinEventos = datos.proximos.length === 0 && datos.pasados.length === 0;
  // El resumen se muestra siempre, también en cero cuando el club aún no publica (Req. 12.8).
  return (
    <>
      <PanelConteos titulo="Resumen del club" conteos={datos.resumen} universidadAnfitriona={universidad} />
      {sinEventos ? (
        <div className="aviso">
          <p>Aún no has publicado eventos.</p>
          <Link to="/org/eventos/nuevo">Publicar evento</Link>
        </div>
      ) : (
        <>
          <ListaEventos titulo="Próximos" eventos={datos.proximos} vacio="No tienes eventos próximos." />
          <ListaEventos titulo="Pasados" eventos={datos.pasados} vacio="Aún no hay eventos pasados." />
        </>
      )}
    </>
  );
}

function ListaEventos({ titulo, eventos, vacio }: { titulo: string; eventos: EventoClubConConteosApi[]; vacio: string }) {
  const idTitulo = useId();
  return (
    <section aria-labelledby={idTitulo}>
      <h2 id={idTitulo}>{titulo}</h2>
      {eventos.length === 0 ? (
        <p className="ayuda">{vacio}</p>
      ) : (
        <ul className="lista-tarjetas">
          {eventos.map((e) => (
            <TarjetaEventoClub key={e.id} evento={e} />
          ))}
        </ul>
      )}
    </section>
  );
}

function TarjetaEventoClub({ evento: e }: { evento: EventoClubConConteosApi }) {
  const c = e.conteos;
  return (
    <li className="tarjeta">
      <h3>
        <Link to={`/org/eventos/${encodeURIComponent(e.id)}`}>{e.titulo}</Link>
        {e.esDemo && <span className="insignia">Demo</span>}
      </h3>
      <p className="meta">
        {fechaYHoras(e.inicio, e.fin)} (hora de Guayaquil) · {TEXTO_MODALIDAD[e.modalidad]}
      </p>
      <p>
        Aforo {e.aforo}: {e.cupoInterno} internos y {e.cupoExterno} externos. Libres: {e.disponibles.internos} internos,{' '}
        {e.disponibles.externos} externos.
      </p>
      <p>
        Externos: {c.reservasExternas} reservas y {c.asistenciasExternas} asistencias de {c.ofrecidos} cupos ofrecidos.
      </p>
      <p>
        Internos: {c.internas.reservas} reservas y {c.internas.asistencias} asistencias.
      </p>
    </li>
  );
}
