// Etiqueta del Estado_Elegibilidad con texto e icono (Req. 7.7, 14.7). El icono es decorativo
// (`aria-hidden`): el estado se entiende por el texto, sin depender del color ni del icono.
import type { ElegibilidadApi } from '../api/tipos';

const PROPS_ICONO = {
  width: 20,
  height: 20,
  viewBox: '0 0 24 24',
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 2.5,
  strokeLinecap: 'round',
  strokeLinejoin: 'round',
  'aria-hidden': true,
  focusable: false,
  className: 'elegibilidad-icono',
} as const;

function IconoPuede() {
  return (
    <svg {...PROPS_ICONO}>
      <circle cx="12" cy="12" r="9" />
      <path d="m8 12.5 2.5 2.5L16 9.5" />
    </svg>
  );
}

function IconoReservado() {
  return (
    <svg {...PROPS_ICONO}>
      <path d="M7 3h10v18l-5-4-5 4z" />
    </svg>
  );
}

function IconoNoPuede() {
  return (
    <svg {...PROPS_ICONO}>
      <circle cx="12" cy="12" r="9" />
      <path d="m5.7 5.7 12.6 12.6" />
    </svg>
  );
}

const PRESENTACION = {
  PUEDE_RESERVAR: { titulo: 'Puedes reservar', clase: 'elegibilidad-puede', Icono: IconoPuede },
  YA_RESERVADO: { titulo: 'Ya reservaste', clase: 'elegibilidad-reservado', Icono: IconoReservado },
  NO_PUEDE_RESERVAR: { titulo: 'No puedes reservar.', clase: 'elegibilidad-no', Icono: IconoNoPuede },
} as const;

/**
 * "Puedes reservar", "Ya reservaste" o "No puedes reservar." seguido del texto del
 * Motivo_Restriccion que envía la API. `id` permite asociarla al botón con `aria-describedby`.
 */
export function EtiquetaElegibilidad({
  elegibilidad,
  id,
  destacada = false,
}: {
  elegibilidad: ElegibilidadApi;
  id?: string;
  /** Bloque a todo el ancho, con el motivo en su propia línea (ficha del evento). */
  destacada?: boolean;
}) {
  const { titulo, clase, Icono } = PRESENTACION[elegibilidad.estado];
  const detalle = elegibilidad.estado === 'NO_PUEDE_RESERVAR' ? elegibilidad.texto : undefined;
  return (
    <p id={id} className={`elegibilidad ${clase}${destacada ? ' elegibilidad-destacada' : ''}`} data-estado={elegibilidad.estado}>
      <Icono />
      <span>
        <strong>{titulo}</strong>
        {detalle && ` ${detalle}`}
      </span>
    </p>
  );
}
