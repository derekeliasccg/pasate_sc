// /catalogo: lista de `GET /eventos` (Req. 7.2) con el Estado_Elegibilidad de la Sesion en cada
// tarjeta, con texto e icono (Req. 7.3, 14.7). El filtro por Universidad_Anfitriona vive en la
// URL (`/catalogo?universidad=UG`), así se puede compartir y sobrevive al inicio de sesión
// (Req. 7.4, 7.12); la API aplica el mismo filtro.
import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { esUniversidad, UNIVERSIDADES, type Universidad } from '@pasate/core';
import type { Resultado } from '../api/http';
import type { EventoApi } from '../api/tipos';
import { EtiquetaElegibilidad } from '../componentes/EtiquetaElegibilidad';
import { Cargando } from '../componentes/Cargando';
import { AvisoError } from '../ui';
import { cuposVisibles, fechaHora, nombreClub, TEXTO_MODALIDAD } from '../formato';
import { useServicios } from '../sesion/Sesion';

const TODAS = '';

export function Catalogo() {
  const { api } = useServicios();
  const [params, setParams] = useSearchParams();
  // Un valor desconocido en la URL se trata como "Todas"; nunca llega a la API.
  const valor = params.get('universidad');
  const universidad: Universidad | undefined = esUniversidad(valor) ? valor : undefined;
  const [r, setR] = useState<Resultado<{ eventos: EventoApi[] }> | null>(null);
  const idFiltro = useId();
  /**
   * Número de la última petición. Un cambio de filtro o un "Reintentar" invalida las anteriores:
   * su respuesta (éxito o error) se descarta para que las tarjetas coincidan con el filtro y la URL.
   */
  const ultimaPeticion = useRef(0);

  const cargar = useCallback(async () => {
    const mia = ++ultimaPeticion.current;
    setR(null);
    const res = await api.listarEventos(universidad);
    if (mia === ultimaPeticion.current) setR(res);
  }, [api, universidad]);

  useEffect(() => {
    void cargar();
    return () => {
      ultimaPeticion.current++;
    };
  }, [cargar]);

  function elegir(nueva: string) {
    setParams(
      (actuales) => {
        const siguientes = new URLSearchParams(actuales);
        if (esUniversidad(nueva)) siguientes.set('universidad', nueva);
        else siguientes.delete('universidad');
        return siguientes;
      },
      { replace: true },
    );
  }

  return (
    <section>
      <h1>Catálogo</h1>
      <div className="campo">
        <label htmlFor={idFiltro}>Universidad anfitriona</label>
        <select id={idFiltro} value={universidad ?? TODAS} onChange={(ev) => elegir(ev.target.value)}>
          <option value={TODAS}>Todas</option>
          {UNIVERSIDADES.map((u) => (
            <option key={u} value={u}>
              {u}
            </option>
          ))}
        </select>
      </div>
      {r === null && <Cargando texto="Cargando eventos…" />}
      {r && !r.ok && <AvisoError mensaje={r.error.mensaje} alReintentar={() => void cargar()} />}
      {r?.ok && r.datos.eventos.length === 0 && (
        <div className="aviso">
          {universidad ? (
            <>
              <p>No hay eventos próximos de {universidad}.</p>
              <button type="button" className="boton-secundario" onClick={() => elegir(TODAS)}>
                Ver todas las universidades
              </button>
            </>
          ) : (
            <p>Todavía no hay eventos publicados.</p>
          )}
        </div>
      )}
      {r?.ok && r.datos.eventos.length > 0 && (
        <ul className="lista-tarjetas">
          {r.datos.eventos.map((e) => (
            <li key={e.id} className="tarjeta">
              <h2>
                <Link to={`/eventos/${encodeURIComponent(e.id)}`}>{e.titulo}</Link>
                {e.esDemo && <span className="insignia">Demo</span>}
              </h2>
              <p className="meta">
                {e.universidadAnfitriona} · {nombreClub(e)}
              </p>
              <p>Facilitador: {e.facilitador.nombre}</p>
              <p>
                {fechaHora(e.inicio)} · {TEXTO_MODALIDAD[e.modalidad]}
              </p>
              {cuposVisibles(e).map((b) => (
                <p key={b.etiqueta}>
                  {b.etiqueta}: <strong>{b.disponibles}</strong>
                  {b.detalle && ` ${b.detalle}`}
                </p>
              ))}
              <EtiquetaElegibilidad elegibilidad={e.elegibilidad} />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
