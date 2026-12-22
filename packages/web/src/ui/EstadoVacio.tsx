// Estado vacío: explica por qué no hay nada y qué hacer (Req. 14.1, 7.5).
import { useId, type ReactNode } from 'react';
import { Icono, type NombreIcono } from './Icono';

export interface EstadoVacioProps {
  titulo: string;
  descripcion?: string;
  icono?: NombreIcono;
  /** Nivel del encabezado según el lugar de la página. */
  nivel?: 1 | 2 | 3;
  /** Acción siguiente (un enlace o un botón). */
  children?: ReactNode;
}

export function EstadoVacio({ titulo, descripcion, icono = 'vacio', nivel = 2, children }: EstadoVacioProps) {
  const idTitulo = useId();
  const Encabezado = nivel === 1 ? 'h1' : nivel === 2 ? 'h2' : 'h3';
  return (
    <section className="ui-vacio" aria-labelledby={idTitulo}>
      <span className="ui-vacio-icono">
        <Icono nombre={icono} tamano={28} />
      </span>
      <Encabezado id={idTitulo} className="ui-vacio-titulo">
        {titulo}
      </Encabezado>
      {descripcion && <p className="ui-vacio-descripcion">{descripcion}</p>}
      {children && <div className="ui-vacio-accion">{children}</div>}
    </section>
  );
}