// Esqueleto de una lista de tarjetas (Req. 14.3): conserva la forma de las tarjetas reales para que
// la página no salte al llegar los datos. Anuncia la carga una sola vez a los lectores de pantalla.
import { Esqueleto } from '../ui';

export interface EsqueletoTarjetasProps {
  /** Texto que anuncian los lectores de pantalla, p. ej. "Cargando eventos…". */
  etiqueta: string;
  cantidad?: number;
}

export function EsqueletoTarjetas({ etiqueta, cantidad = 4 }: EsqueletoTarjetasProps) {
  return (
    <div>
      <p className="ui-solo-lector" role="status">
        {etiqueta}
      </p>
      <ul className="lista-tarjetas" aria-hidden="true">
        {Array.from({ length: cantidad }, (_, i) => (
          <li key={i} className="ui-tarjeta tarjeta-esqueleto">
            <div className="tarjeta-esqueleto-fila">
              <Esqueleto forma="avatar" />
              <Esqueleto forma="texto" />
            </div>
            <Esqueleto forma="titulo" />
            <Esqueleto forma="texto" lineas={3} />
          </li>
        ))}
      </ul>
    </div>
  );
}
