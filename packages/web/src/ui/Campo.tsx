// Campo de formulario (Req. 14.1, 15.2): etiqueta visible asociada, ayuda y error enlazados con
// `aria-describedby`, `aria-invalid` cuando hay error y objetivo táctil ≥ 44 px.
import { useId, type InputHTMLAttributes, type ReactNode } from 'react';
import { clases } from './clases';

/** Atributos que el control debe recibir para quedar asociado a su etiqueta, ayuda y error. */
export interface PropsControl {
  id: string;
  'aria-describedby'?: string;
  'aria-invalid'?: true;
  required?: boolean;
}

export interface CampoProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'children'> {
  etiqueta: string;
  ayuda?: string;
  /** Mensaje de error del campo; marca el control como inválido. */
  error?: string;
  /** Para `select`, `textarea` u otro control: recibe los atributos de asociación. */
  control?: (props: PropsControl) => ReactNode;
}

export function Campo({ etiqueta, ayuda, error, control, id, className, required, ...resto }: CampoProps) {
  const idAuto = useId();
  const idControl = id ?? `campo-${idAuto}`;
  const idAyuda = ayuda ? `${idControl}-ayuda` : undefined;
  const idError = error ? `${idControl}-error` : undefined;
  const descritoPor = [idAyuda, idError].filter(Boolean).join(' ') || undefined;
  const propsControl: PropsControl = {
    id: idControl,
    'aria-describedby': descritoPor,
    'aria-invalid': error ? true : undefined,
    required: required || undefined,
  };
  return (
    <div className={clases('ui-campo', error && 'ui-campo-con-error', className)}>
      <label className="ui-campo-etiqueta" htmlFor={idControl}>
        {etiqueta}
        {required && <span className="ui-campo-obligatorio"> (obligatorio)</span>}
      </label>
      {ayuda && (
        <p id={idAyuda} className="ui-campo-ayuda">
          {ayuda}
        </p>
      )}
      {control ? control(propsControl) : <input className="ui-campo-control" {...propsControl} {...resto} />}
      {error && (
        <p id={idError} className="ui-campo-error">
          {error}
        </p>
      )}
    </div>
  );
}