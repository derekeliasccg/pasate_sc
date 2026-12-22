// Iconos de trazo propios (una sola familia: 24×24, trazo 2, extremos redondos). Decorativos por
// defecto (`aria-hidden`): el significado siempre va en un texto al lado.
import type { SVGProps } from 'react';

const TRAZOS = {
  catalogo: 'M7 3v3M17 3v3M4 8h16M5 5h14a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1z',
  reservas: 'M4 8a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v2a2 2 0 0 0 0 4v2a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-2a2 2 0 0 0 0-4zM14 6v12',
  clubes: 'M9 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM3 20v-1a5 5 0 0 1 5-5h2a5 5 0 0 1 5 5v1M16 5.5a3 3 0 0 1 0 5M18 14.5a5 5 0 0 1 3 4.5v1',
  indicadores: 'M5 20V11M12 20V4M19 20v-6',
  perfil: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21v-1a6 6 0 0 1 6-6h4a6 6 0 0 1 6 6v1',
  mas: 'M5 12h.01M12 12h.01M19 12h.01',
  evento: 'M12 5v14M5 12h14',
  alerta: 'M12 4 2.8 20h18.4zM12 10v4.5M12 17.5h.01',
  vacio: 'M4 13l2.5-7h11L20 13M4 13v5a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-5M4 13h4.5a1.5 1.5 0 0 1 1.5 1.5 2 2 0 0 0 4 0 1.5 1.5 0 0 1 1.5-1.5H20',
  exito: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM8 12.5l2.5 2.5L16 9.5',
  aviso: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 8v5M12 16h.01',
} as const;

export type NombreIcono = keyof typeof TRAZOS;

export interface IconoProps extends Omit<SVGProps<SVGSVGElement>, 'children'> {
  nombre: NombreIcono;
  tamano?: number;
}

export function Icono({ nombre, tamano = 22, className, ...resto }: IconoProps) {
  return (
    <svg
      width={tamano}
      height={tamano}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
      className={className ? `ui-icono ${className}` : 'ui-icono'}
      {...resto}
    >
      <path d={TRAZOS[nombre]} />
    </svg>
  );
}
