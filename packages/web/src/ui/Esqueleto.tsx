// Marcador de carga con la forma del contenido (Req. 14.1). Los bloques son decorativos; el
// `role="status"` con texto solo para lectores anuncia la carga una vez.
import { clases } from './clases';

export interface EsqueletoProps {
  forma?: 'texto' | 'titulo' | 'bloque' | 'avatar';
  /** Número de líneas (solo forma `texto`). */
  lineas?: number;
  /** Texto que anuncian los lectores de pantalla; sin él, el esqueleto es solo decorativo. */
  etiqueta?: string;
}

export function Esqueleto({ forma = 'texto', lineas = 1, etiqueta }: EsqueletoProps) {
  const cantidad = forma === 'texto' ? Math.max(1, lineas) : 1;
  const bloques = Array.from({ length: cantidad }, (_, i) => (
    <span
      key={i}
      className={clases('ui-esqueleto', `ui-esqueleto-${forma}`, forma === 'texto' && i === cantidad - 1 && cantidad > 1 && 'ui-esqueleto-corta')}
      aria-hidden="true"
    />
  ));
  if (!etiqueta) {
    return (
      <span className="ui-esqueleto-grupo" aria-hidden="true">
        {bloques}
      </span>
    );
  }
  return (
    <span className="ui-esqueleto-grupo" role="status">
      <span className="ui-solo-lector">{etiqueta}</span>
      {bloques}
    </span>
  );
}