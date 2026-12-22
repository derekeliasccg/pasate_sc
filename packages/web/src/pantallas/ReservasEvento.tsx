// /org/eventos/:id: panel de un evento del club (Req. 11.2, 12.1–12.3, 12.9) desde
// `GET /club/eventos/:id/reservas`.
// - Tabla de reservas con nombre y apellido, Universidad, carrera, Interna/Externa y Asistencia;
//   la API nunca envía correos (Req. 3.9, 11.2). A 600 px o menos cada reserva se ve como tarjeta
//   apilada con etiquetas visibles y "Marcar asistencia" junto al nombre, sin desplazamiento
//   horizontal (Req. 15.1, revisión 5.6).
// - "Marcar asistencia" por reserva sin Asistencia. Mientras la marca está en curso el botón queda
//   deshabilitado y un segundo clic no envía otro PUT. La respuesta del PUT se aplica a la fila y
//   luego se releen las reservas para refrescar los conteos sin recargar la página (Req. 12.9).
//   Si la API responde `cambiado: false`, la fila indica "Ya estaba registrada" (Req. 11.6).
// - Si la relectura falla, la tabla y los conteos anteriores siguen visibles, marcados como
//   pendientes de actualizar, con "Reintentar" (criterio de la revisión 3.9).
// - Solo se aplica la respuesta de la última lectura pedida (criterio de la revisión 3.13).
import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { Link, useParams } from 'react-router';
import type { ErrorCliente } from '../api/http';
import type { ReservaDeEventoApi, ReservasDeEventoApi } from '../api/tipos';
import { PanelConteos } from '../componentes/PanelConteos';
import { Cargando } from '../componentes/Cargando';
import { fechaHora, fechaYHoras, TEXTO_MODALIDAD, TEXTO_POLITICA_CORTO, TEXTO_TIPO_RESERVA } from '../formato';
import { useServicios } from '../sesion/Sesion';
import { AvisoError, Boton, claseBoton, EstadoVacio, Etiqueta, EtiquetaUniversidad, Icono, Insignia } from '../ui';

interface AvisoFila {
  tipo: 'exito' | 'info' | 'error';
  texto: string;
}

const MENSAJE_PROHIBIDO = 'Solo los organizadores del club anfitrión pueden ver y gestionar las reservas de este evento.';

/** Mensaje de un rechazo de la marca de Asistencia. */
function mensajeErrorMarca(error: ErrorCliente): string {
  if (error.estado === 403) return 'No tienes permiso para marcar asistencias en este evento.';
  if (error.estado === 404) return 'Esta reserva ya no existe en el evento.';
  return `No pudimos marcar la asistencia. ${error.mensaje}`;
}

/** Columnas de la tabla de reservas; son también las etiquetas visibles de cada tarjeta. */
const COLUMNAS_RESERVAS = ['Estudiante', 'Universidad', 'Carrera', 'Tipo', 'Asistencia'] as const;

const nombreEstudiante = (x: ReservaDeEventoApi) =>
  x.estudiante ? `${x.estudiante.nombre} ${x.estudiante.apellido}` : 'Estudiante no disponible';

export function ReservasEvento() {
  const { id = '' } = useParams();
  const { api } = useServicios();
  /** Última lectura válida; se conserva aunque falle una relectura posterior. */
  const [datos, setDatos] = useState<ReservasDeEventoApi | null>(null);
  const [errorCarga, setErrorCarga] = useState<ErrorCliente | null>(null);
  const [errorActualizacion, setErrorActualizacion] = useState<ErrorCliente | null>(null);
  /** Tras una marca, los conteos pueden no incluirla hasta releerlos con éxito. */
  const [conteosPendientes, setConteosPendientes] = useState(false);
  /** Reservas con una marca en curso (para deshabilitar sus botones). */
  const [marcando, setMarcando] = useState<ReadonlySet<string>>(new Set());
  /** Guardia síncrona contra dobles envíos, antes de que React vuelva a pintar. */
  const enCurso = useRef(new Set<string>());
  const [avisos, setAvisos] = useState<Readonly<Record<string, AvisoFila>>>({});
  /** Solo se aplica la respuesta de la última lectura pedida. */
  const ultimaLectura = useRef(0);
  /** Evento que se muestra; las marcas que terminan tras cambiar de evento se descartan. */
  const idActual = useRef(id);
  const idTitulo = useId();
  const idTabla = useId();

  const cargar = useCallback(async () => {
    const mia = ++ultimaLectura.current;
    setErrorCarga(null);
    const res = await api.obtenerReservasDeEvento(id);
    if (mia !== ultimaLectura.current) return;
    if (res.ok) setDatos(res.datos);
    else setErrorCarga(res.error);
  }, [api, id]);

  // Relee reservas y conteos sin quitar los datos ya mostrados (Req. 12.9).
  const actualizar = useCallback(async () => {
    const mia = ++ultimaLectura.current;
    const res = await api.obtenerReservasDeEvento(id);
    if (mia !== ultimaLectura.current) return;
    if (res.ok) {
      setDatos(res.datos);
      setConteosPendientes(false);
      setErrorActualizacion(null);
    } else {
      setErrorActualizacion(res.error);
    }
  }, [api, id]);

  useEffect(() => {
    idActual.current = id;
    enCurso.current = new Set();
    setDatos(null);
    setErrorActualizacion(null);
    setConteosPendientes(false);
    setMarcando(new Set());
    setAvisos({});
    void cargar();
    return () => {
      ultimaLectura.current++;
    };
  }, [id, cargar]);

  async function marcar(reservaId: string) {
    if (enCurso.current.has(reservaId)) return;
    const evento = id;
    const pendientes = enCurso.current;
    pendientes.add(reservaId);
    setMarcando(new Set(pendientes));
    setAvisos((a) => {
      const resto = { ...a };
      delete resto[reservaId];
      return resto;
    });

    const res = await api.marcarAsistencia(evento, reservaId);
    if (idActual.current !== evento) return;
    pendientes.delete(reservaId);
    setMarcando(new Set(pendientes));

    if (!res.ok) {
      setAvisos((a) => ({ ...a, [reservaId]: { tipo: 'error', texto: mensajeErrorMarca(res.error) } }));
      return;
    }
    const { cambiado, asistencia } = res.datos;
    setDatos((d) => d && { ...d, reservas: d.reservas.map((x) => (x.reservaId === reservaId ? { ...x, asistencia } : x)) });
    setAvisos((a) => ({
      ...a,
      [reservaId]: cambiado ? { tipo: 'exito', texto: 'Asistencia registrada.' } : { tipo: 'info', texto: 'Ya estaba registrada.' },
    }));
    setConteosPendientes(true);
    void actualizar();
  }

  if (datos === null) {
    if (errorCarga === null) return <Cargando texto="Cargando las reservas del evento…" />;
    if (errorCarga.estado === 403 || errorCarga.estado === 404) {
      return (
        <section>
          <AvisoError mensaje={errorCarga.estado === 403 ? MENSAJE_PROHIBIDO : 'Este evento no existe.'} />
          <Link to="/org/eventos" className={claseBoton('secundario')}>
            Volver a Mis eventos
          </Link>
        </section>
      );
    }
    return <AvisoError mensaje={errorCarga.mensaje} alReintentar={() => void cargar()} />;
  }

  const e = datos.evento;
  return (
    <article>
      <Link to="/org/eventos" className="ficha-volver">
        ← Mis eventos
      </Link>
      <header className="ficha-cabecera">
        <div className="linea-club">
          <EtiquetaUniversidad universidad={e.universidadAnfitriona} />
          {e.esDemo && <Insignia />}
        </div>
        <h1>{e.titulo}</h1>
        <p className="ficha-cuando">
          <Icono nombre="catalogo" tamano={20} /> {fechaYHoras(e.inicio, e.fin)} (hora de Guayaquil) · {TEXTO_MODALIDAD[e.modalidad]} ·{' '}
          {TEXTO_POLITICA_CORTO[e.politica]}
        </p>
      </header>
      <p>
        Aforo {e.aforo}: {e.cupoInterno} internos y {e.cupoExterno} externos. Libres: {e.disponibles.internos} internos,{' '}
        {e.disponibles.externos} externos.
      </p>
      <p>
        <Link className="enlace-tactil" to={`/eventos/${encodeURIComponent(e.id)}`}>Ver ficha del evento</Link>
      </p>

      <PanelConteos
        titulo="Conteos del evento"
        conteos={datos.conteos}
        universidadAnfitriona={e.universidadAnfitriona}
        pendiente={conteosPendientes}
      />
      {errorActualizacion && (
        <AvisoError
          mensaje={`No pudimos actualizar las reservas y los conteos; los datos pueden estar desactualizados. ${errorActualizacion.mensaje}`}
          alReintentar={() => void actualizar()}
        />
      )}

      <section aria-labelledby={idTitulo}>
        <h2 id={idTitulo}>Reservas</h2>
        {datos.reservas.length === 0 ? (
          <EstadoVacio
            nivel={3}
            icono="reservas"
            titulo="Aún no hay reservas para este evento"
            descripcion="Cuando un estudiante reserve, aparecerá aquí y podrás marcar su asistencia."
          >
            <Link to={`/eventos/${encodeURIComponent(e.id)}`} className={claseBoton('secundario')}>
              Ver la ficha que ven los estudiantes
            </Link>
          </EstadoVacio>
        ) : (
          // Una sola tabla para todos los anchos (un botón por reserva en el DOM). En pantallas
          // estrechas el CSS la reorganiza en tarjetas apiladas; los roles explícitos conservan la
          // semántica de tabla aunque el CSS cambie su `display`.
          <table className="tabla tabla-reservas" role="table" aria-labelledby={idTabla}>
            <caption id={idTabla}>Reservas del evento ({datos.reservas.length})</caption>
            <thead role="rowgroup">
              <tr role="row">
                {COLUMNAS_RESERVAS.map((c) => (
                  <th key={c} scope="col" role="columnheader">
                    {c}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody role="rowgroup">
              {datos.reservas.map((x) => (
                <FilaReserva
                  key={x.reservaId}
                  reserva={x}
                  marcando={marcando.has(x.reservaId)}
                  aviso={avisos[x.reservaId]}
                  alMarcar={() => void marcar(x.reservaId)}
                />
              ))}
            </tbody>
          </table>
        )}
      </section>
    </article>
  );
}

function FilaReserva({
  reserva: x,
  marcando,
  aviso,
  alMarcar,
}: {
  reserva: ReservaDeEventoApi;
  marcando: boolean;
  aviso: AvisoFila | undefined;
  alMarcar: () => void;
}) {
  const nombre = nombreEstudiante(x);
  // `data-label` es la etiqueta visible de cada dato cuando la fila se muestra como tarjeta.
  return (
    <tr role="row">
      <th scope="row" role="rowheader" data-label="Estudiante">
        {nombre}
      </th>
      <td role="cell" className="celda-dato" data-label="Universidad">
        {x.estudiante ? <EtiquetaUniversidad universidad={x.estudiante.universidad} /> : '—'}
      </td>
      <td role="cell" className="celda-dato" data-label="Carrera">
        {x.estudiante?.carrera || '—'}
      </td>
      <td role="cell" className="celda-dato" data-label="Tipo">
        <Etiqueta tono={x.tipo === 'EXTERNA' ? 'info' : 'neutra'}>{TEXTO_TIPO_RESERVA[x.tipo]}</Etiqueta>
      </td>
      <td role="cell" className="celda-asistencia" data-label="Asistencia">
        {x.asistencia ? (
          <Etiqueta tono="exito" icono="exito">
            Asistió · {fechaHora(x.asistencia)}
          </Etiqueta>
        ) : (
          <Boton cargando={marcando} onClick={alMarcar}>
            {/* El espacio va fuera del texto oculto para que el nombre accesible no pegue las palabras. */}
            {marcando ? 'Marcando…' : 'Marcar asistencia'}{' '}
            <span className="ui-solo-lector">{marcando ? `la asistencia de ${nombre}` : `de ${nombre}`}</span>
          </Boton>
        )}
        {aviso && (
          <p className={`aviso-fila aviso-fila-${aviso.tipo}`} role={aviso.tipo === 'error' ? 'alert' : 'status'}>
            {aviso.texto}
          </p>
        )}
      </td>
    </tr>
  );
}
