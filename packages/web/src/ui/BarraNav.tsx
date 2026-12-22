// Barra de navegación (Req. 14.1, 15.2): inferior y fija en móvil, horizontal bajo la cabecera desde
// 768 px. Cada destino lleva icono y texto visibles; el activo se marca con `aria-current="page"`,
// con peso de letra y con un indicador, no solo con color.
import { Link, useLocation } from 'react-router';
import { Icono, type NombreIcono } from './Icono';

export interface DestinoNav {
  etiqueta: string;
  ruta: string;
  icono: NombreIcono;
  /**
   * Decide si el destino está activo para la ruta actual. Sin él, solo lo está su propia ruta.
   * Sirve para que una pantalla de detalle (p. ej. la ficha de un evento) marque su sección.
   */
  activoEn?: (ruta: string) => boolean;
}

export interface BarraNavProps {
  destinos: readonly DestinoNav[];
  etiquetaAria?: string;
}

export function BarraNav({ destinos, etiquetaAria = 'Principal' }: BarraNavProps) {
  const { pathname } = useLocation();
  return (
    <nav className="ui-barranav" aria-label={etiquetaAria}>
      <ul className="ui-barranav-lista">
        {destinos.map((d) => {
          const activo = d.activoEn ? d.activoEn(pathname) : pathname === d.ruta;
          return (
            <li key={d.ruta} className="ui-barranav-item">
              <Link to={d.ruta} className="ui-barranav-enlace" aria-current={activo ? 'page' : undefined}>
                <Icono nombre={d.icono} />
                <span className="ui-barranav-texto">{d.etiqueta}</span>
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
