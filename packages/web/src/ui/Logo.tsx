// Logo de Pásate: la "P" de línea cruzada por una onda coral, redibujada en vectores propios a
// partir de `branding/logo/`. Variantes: solo símbolo o símbolo con el nombre; sobre fondo claro
// (marino) u oscuro (crema). La animación de trazo es solo CSS (estilos/logo.css) y se apaga con
// `prefers-reduced-motion`.
export type VarianteLogo = 'simbolo' | 'completo';
export type TonoLogo = 'sobre-claro' | 'sobre-oscuro';

export interface LogoProps {
  variante?: VarianteLogo;
  tono?: TonoLogo;
  /** Dibuja el trazo del símbolo al montarse (pantalla de ingreso). */
  animado?: boolean;
  className?: string;
}

// Coordenadas del símbolo, medidas sobre logo_color.jpeg y trasladadas para que empiecen en 0.
const MARCO =
  'M337 367H520A165 165 0 0 1 668.3 604.3L635 588A128 128 0 0 0 520 404H375V758H431V535A80 80 0 0 1 591 535V570L553 553V535A42 42 0 0 0 469 535V797H337Z';
const PANZA = 'M469 697H520A165 165 0 0 0 625 660L553 625V660H469Z';
const ONDA = 'M375 613C430 575 470 566 515 566C575 566 615 608 700 626V660C615 648 575 601 515 599C470 599 430 622 375 658Z';

/** Solo el símbolo, sin envoltorio: se reutiliza en el logo y en `public/favicon.svg`. */
export function SimboloPasate({ animado = false }: { animado?: boolean }) {
  return (
    <svg
      className={animado ? 'ui-logo-simbolo ui-logo-animado' : 'ui-logo-simbolo'}
      viewBox="0 0 371 438"
      aria-hidden="true"
      focusable="false"
    >
      <g transform="translate(-333 -363)">
        <path className="ui-logo-onda" d={ONDA} pathLength={1} />
        <path className="ui-logo-tinta" d={MARCO} pathLength={1} />
        <path className="ui-logo-tinta" d={PANZA} pathLength={1} />
      </g>
    </svg>
  );
}

export function Logo({ variante = 'completo', tono = 'sobre-claro', animado = false, className }: LogoProps) {
  const clases = ['ui-logo', `ui-logo-${tono}`, className].filter(Boolean).join(' ');
  return (
    <span className={clases} role="img" aria-label="Pásate">
      <SimboloPasate animado={animado} />
      {variante === 'completo' && (
        <span className="ui-logo-nombre" aria-hidden="true">
          P<span className="ui-logo-a">a</span>sate
        </span>
      )}
    </span>
  );
}
