// Aviso informativo del Sistema_Visual (Req. 14.1, 14.6): confirmaciones en la misma pantalla,
// avisos de demo y notas. El tono y el icono refuerzan el texto, nunca lo sustituyen. Para
// errores se usa AvisoError. Con `titulo`, el aviso queda nombrado por él (`aria-labelledby`).
import { useId, type HTMLAttributes, type ReactNode } from 'react';
import { clases } from './clases';
import { Icono, type NombreIcono } from './Icono';

export type TonoAviso = 'exito' | 'info' | 'aviso';

export interface AvisoProps extends Omit<HTMLAttributes<HTMLDivElement>, 'title'> {
  tono?: TonoAviso;
  titulo?: string;
  /** Nivel del encabezado de `titulo`. */
  nivel?: 2 | 3;
  /** `status` anuncia el cambio a lectores de pantalla; `note` es contenido fijo. */
  role?: 'status' | 'note' | 'alert';
  children?: ReactNode;
}

const ICONO_POR_TONO: Readonly<Record<TonoAviso, NombreIcono>> = {
  exito: 'exito',
  info: 'aviso',
  aviso: 'alerta',
};

export function Aviso({ tono = 'info', titulo, nivel = 2, role = 'status', className, children, ...resto }: AvisoProps) {
  const idTitulo = useId();
  const Encabezado = nivel === 2 ? 'h2' : 'h3';
  return (
    <div
      role={role}
      aria-labelledby={titulo ? idTitulo : undefined}
      className={clases('ui-aviso', `ui-aviso-${tono}`, className)}
      {...resto}
    >
      <Icono nombre={ICONO_POR_TONO[tono]} />
      <div className="ui-aviso-cuerpo">
        {titulo && (
          <Encabezado id={idTitulo} className="ui-aviso-titulo">
            {titulo}
          </Encabezado>
        )}
        {children}
      </div>
    </div>
  );
}
