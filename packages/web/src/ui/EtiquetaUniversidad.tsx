// Universidad con el color de plataforma (Req. 14.2). El nombre va en texto: el color y el punto
// refuerzan, nunca son el único indicador.
import type { Universidad } from '@pasate/core';
import { clases } from './clases';
import { PRESENTACION_UNIVERSIDAD } from './universidades';

export function EtiquetaUniversidad({ universidad, className }: { universidad: Universidad; className?: string }) {
  const { nombre, clase } = PRESENTACION_UNIVERSIDAD[universidad];
  return (
    <span className={clases('ui-etiqueta', 'ui-etiqueta-univ', clase, className)}>
      <span className="ui-punto-univ" aria-hidden="true" />
      {nombre}
    </span>
  );
}