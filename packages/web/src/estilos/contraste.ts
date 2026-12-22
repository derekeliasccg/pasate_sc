// Contraste WCAG 2.x entre dos colores hexadecimales (#rgb o #rrggbb). Lo usan las pruebas de los
// tokens (Req. 15.5): los pares de texto y fondo de tokens.css deben llegar a 4.5:1.

function canal(valor: number): number {
  const c = valor / 255;
  return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

/** Luminancia relativa de un color `#rgb` o `#rrggbb`. */
export function luminancia(hex: string): number {
  const limpio = hex.trim().replace(/^#/, '');
  const completo = limpio.length === 3 ? limpio.replace(/./g, '$&$&') : limpio;
  if (!/^[0-9a-f]{6}$/i.test(completo)) throw new Error(`Color no válido: ${hex}`);
  const [r, g, b] = [0, 2, 4].map((i) => canal(parseInt(completo.slice(i, i + 2), 16)));
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
}

/** Razón de contraste entre 1 y 21; no depende del orden de los colores. */
export function razonContraste(a: string, b: string): number {
  const [x, y] = [luminancia(a), luminancia(b)];
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}