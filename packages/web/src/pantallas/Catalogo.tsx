// /catalogo: lista de `GET /eventos` (Req. 7.2) con el Estado_Elegibilidad de la Sesion en cada
// tarjeta, con texto e icono (Req. 7.3, 14.7). El filtro por universidad llega en la tarea 3.13.
import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router';
import type { Resultado } from '../api/http';
import type { EventoApi } from '../api/tipos';
import { EtiquetaElegibilidad } from '../componentes/EtiquetaElegibilidad';
import { AvisoError, Cargando } from '../componentes/Rutas';
import { cuposVisibles, fechaHora, nombreClub, TEXTO_MODALIDAD } from '../formato';
import { useServicios } from '../sesion/Sesion';

export function Catalogo() {
  const { api } = useServicios();
  const [r, setR] = useState<Resultado<{ eventos: EventoApi[] }> | null>(null);

  const cargar = useCallback(async () => {
    setR(null);
    setR(await api.listarEventos());
  }, [api]);

  useEffect(() => {
    void cargar();
  }, [cargar]);

  return (
    <section>
      <h1>Catálogo</h1>
      {r === null && <Cargando texto="Cargando eventos…" />}
      {r && !r.ok && <AvisoError mensaje={r.error.mensaje} alReintentar={() => void cargar()} />}
      {r?.ok && r.datos.eventos.length === 0 && <p>Todavía no hay eventos publicados.</p>}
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
