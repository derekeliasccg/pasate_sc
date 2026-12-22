// Botón del Sistema_Visual (Req. 14.1, 15.2): objetivo táctil ≥ 44 px, foco visible y estado de carga.
import type { ButtonHTMLAttributes } from 'react';
import { clases } from './clases';

export type VarianteBoton = 'primario' | 'secundario' | 'fantasma' | 'peligro';

export interface BotonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variante?: VarianteBoton;
  /** Deshabilita el botón y muestra un indicador; el texto se conserva para lectores de pantalla. */
  cargando?: boolean;
  /** Ocupa todo el ancho disponible. */
  bloque?: boolean;
}

/** Clases de un botón para un enlace (`<Link>`) que lleva a otra pantalla y debe verse como botón. */
export function claseBoton(variante: VarianteBoton = 'primario', bloque = false): string {
  return clases('ui-boton', `ui-boton-${variante}`, bloque && 'ui-boton-bloque');
}

export function Boton({
  variante = 'primario',
  cargando = false,
  bloque = false,
  type = 'button',
  disabled,
  className,
  children,
  ...resto
}: BotonProps) {
  return (
    <button
      type={type}
      disabled={disabled || cargando}
      aria-busy={cargando || undefined}
      className={clases('ui-boton', `ui-boton-${variante}`, bloque && 'ui-boton-bloque', className)}
      {...resto}
    >
      {cargando && <span className="ui-boton-giro" aria-hidden="true" />}
      {children}
    </button>
  );
}