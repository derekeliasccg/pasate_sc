// Etiqueta (chip) e Insignia "Demo" (Req. 14.1, 14.7): el significado va siempre en el texto; el
// tono y el icono solo lo refuerzan.
import type { ReactNode } from 'react';
import { clases } from './clases';
import { Icono, type NombreIcono } from './Icono';

export type TonoEtiqueta = 'neutra' | 'exito' | 'aviso' | 'error' | 'info';

export interface EtiquetaProps {
  tono?: TonoEtiqueta;
  icono?: NombreIcono;
  children: ReactNode;
  className?: string;
}

export function Etiqueta({ tono = 'neutra', icono, children, className }: EtiquetaProps) {
  return (
    <span className={clases('ui-etiqueta', `ui-etiqueta-${tono}`, className)}>
      {icono && <Icono nombre={icono} tamano={16} />}
      {children}
    </span>
  );
}

/** Marca de los datos de demostración (Req. 4.5, 5.10). */
export function Insignia({ children = 'Demo', className }: { children?: ReactNode; className?: string }) {
  return <span className={clases('ui-insignia', className)}>{children}</span>;
}