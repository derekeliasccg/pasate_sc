// Tarjeta del Sistema_Visual: superficie con borde, radio de 12 a 16 px y una sola elevación.
import type { ElementType, HTMLAttributes, ReactNode } from 'react';
import { clases } from './clases';

export interface TarjetaProps extends HTMLAttributes<HTMLElement> {
  como?: 'div' | 'article' | 'section' | 'li';
  /** Fondo hundido para bloques secundarios (p. ej. conteos internos). */
  hundida?: boolean;
  /** Resalta al pasar el cursor; úsala cuando toda la tarjeta lleva a otra pantalla. */
  interactiva?: boolean;
  children?: ReactNode;
}

export function Tarjeta({ como = 'div', hundida = false, interactiva = false, className, children, ...resto }: TarjetaProps) {
  const Raiz: ElementType = como;
  return (
    <Raiz
      className={clases('ui-tarjeta', hundida && 'ui-tarjeta-hundida', interactiva && 'ui-tarjeta-interactiva', className)}
      {...resto}
    >
      {children}
    </Raiz>
  );
}