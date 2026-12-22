// /catalogo: lista de `GET /eventos` (Req. 7.2) con el Estado_Elegibilidad de la Sesion en cada
// tarjeta, con texto e icono (Req. 7.3, 14.7). El filtro por Universidad_Anfitriona vive en la
// URL (`/catalogo?universidad=UG`), así se puede compartir y sobrevive al inicio de sesión
// (Req. 7.4, 7.12); la API aplica el mismo filtro.
import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { esUniversidad, UNIVERSIDADES, type Universidad } from '@pasate/core';
import type { Resultado } from '../api/http';
import type { EventoApi } from '../api/tipos';
import { EtiquetaElegibilidad } from '../componentes/EtiquetaElegibilidad';
import { EsqueletoTarjetas } from '../componentes/EsqueletoTarjetas';
import { LineaClub } from '../componentes/LineaClub';
import { cuposVisibles, fechaHora, TEXTO_MODALIDAD } from '../formato';
import { useServicios } from '../sesion/Sesion';
import { AvisoError, Boton, Campo, EstadoVacio, Icono, Tarjeta } from '../ui';

const TODAS = '';

export function Catalogo() {
  const { api } = useServicios();
  const [params, setParams] = useSearchParams();
  // Un valor desconocido en la URL se trata como "Todas"; nunca llega a la API.
  const valor = params.get('universidad');
  const universidad: Universidad | undefined = esUniversidad(valor) ? valor : undefined;
  const [r, setR] = useState<Resultado<{ eventos: EventoApi[] }> | null>(null);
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
    <section className="pantalla">
      <h1>Catálogo</h1>
      <p className="pantalla-lema">Talleres de las tres universidades. Cada tarjeta te dice si puedes reservar y, si no, por qué.</p>
      <Campo
        etiqueta="Universidad anfitriona"
        className="filtro-catalogo"
        control={(props) => (
          <select {...props} className="ui-campo-control" value={universidad ?? TODAS} onChange={(ev) => elegir(ev.target.value)}>
            <option value={TODAS}>Todas</option>
            {UNIVERSIDADES.map((u) => (
              <option key={u} value={u}>
                {u}
              </option>
            ))}
          </select>
        )}
      />
      {r === null && <EsqueletoTarjetas etiqueta="Cargando eventos…" />}
      {r && !r.ok && <AvisoError mensaje={r.error.mensaje} alReintentar={() => void cargar()} />}
      {r?.ok && r.datos.eventos.length === 0 && (
        <EstadoVacio
          icono="catalogo"
          nivel={2}
          titulo={universidad ? `No hay eventos próximos de ${universidad}` : 'Todavía no hay eventos publicados'}
          descripcion={
            universidad
              ? 'Prueba con otra universidad o mira todos los talleres.'
              : 'Cuando un club publique un taller, aparecerá aquí.'
          }
        >
          {universidad && (
            <Boton variante="secundario" onClick={() => elegir(TODAS)}>
              Ver todas las universidades
            </Boton>
          )}
        </EstadoVacio>
      )}
      {r?.ok && r.datos.eventos.length > 0 && (
        <ul className="lista-tarjetas">
          {r.datos.eventos.map((e) => (
            <Tarjeta key={e.id} como="li" interactiva className="tarjeta-evento">
              <LineaClub evento={e} />
              <h2 className="tarjeta-evento-titulo">
                <Link className="tarjeta-evento-enlace" to={`/eventos/${encodeURIComponent(e.id)}`}>
                  {e.titulo}
                </Link>
              </h2>
              <p className="tarjeta-evento-dato">Facilitador: {e.facilitador.nombre}</p>
              <p className="tarjeta-evento-dato tarjeta-evento-cuando">
                <Icono nombre="catalogo" tamano={18} /> {fechaHora(e.inicio)} · {TEXTO_MODALIDAD[e.modalidad]}
              </p>
              {cuposVisibles(e).map((b) => (
                <p key={b.etiqueta} className="tarjeta-evento-dato">
                  {b.etiqueta}: <strong>{b.disponibles}</strong>
                  {b.detalle && ` ${b.detalle}`}
                </p>
              ))}
              <EtiquetaElegibilidad elegibilidad={e.elegibilidad} />
            </Tarjeta>
          ))}
        </ul>
      )}
    </section>
  );
}
