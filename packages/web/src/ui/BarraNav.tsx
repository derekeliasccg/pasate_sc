// Barra de navegación (Req. 14.1, 15.2): inferior y fija en móvil, horizontal bajo la cabecera desde
// 768 px. Cada destino lleva icono y texto visibles; el activo se marca con `aria-current="page"`,
// con peso de letra y con un indicador, no solo con color.
import { NavLink } from 'react-router';
import { Icono, type NombreIcono } from './Icono';

export interface DestinoNav {
  etiqueta: string;
  ruta: string;
  icono: NombreIcono;
}

export interface BarraNavProps {
  destinos: readonly DestinoNav[];
  etiquetaAria?: string;
}

export function BarraNav({ destinos, etiquetaAria = 'Principal' }: BarraNavProps) {
  return (
    <nav className="ui-barranav" aria-label={etiquetaAria}>
      <ul className="ui-barranav-lista">
        {destinos.map((d) => (
          <li key={d.ruta} className="ui-barranav-item">
            <NavLink to={d.ruta} end className="ui-barranav-enlace">
              <Icono nombre={d.icono} />
              <span className="ui-barranav-texto">{d.etiqueta}</span>
            </NavLink>
          </li>
        ))}
      </ul>
    </nav>
  );
}