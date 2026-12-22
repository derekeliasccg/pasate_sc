// Espera acotada para las lecturas que dependen de GSI2 (Mis reservas `USER#…` y Mis eventos
// `CLUB#…`). El índice es eventualmente consistente: justo después de una escritura puede
// devolver todavía la versión anterior. `esperarHasta` repite la lectura hasta que la condición
// se cumple o se agota el plazo.
//
// Solo se usa con GET idempotentes. Nunca se repite un POST ni un PUT: la escritura se hace una
// vez y lo único que se espera es que el índice la refleje.

/** Plazo e intervalo para las lecturas de GSI2 en las pruebas de extremo a extremo. */
export const ESPERA_GSI2 = { plazoMs: 5000, intervaloMs: 100 } as const;

export interface OpcionesEspera {
  /** Tiempo máximo total desde la primera lectura. */
  plazoMs: number;
  /** Pausa entre lecturas. */
  intervaloMs: number;
  /** Estado HTTP que debe tener cada lectura (200 por defecto). Cualquier otro falla de inmediato. */
  estado?: number;
  /** Qué se espera, para el mensaje de error. */
  descripcion?: string;
}

const dormir = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/**
 * Repite `leer` hasta que `condicion` se cumple y devuelve esa respuesta.
 * Falla de inmediato si una lectura devuelve un estado HTTP distinto del esperado, y falla con
 * un mensaje que indica el plazo y el número de lecturas si la condición no se cumple a tiempo.
 */
export async function esperarHasta<R extends { estado: number; cuerpo?: unknown }>(
  leer: () => Promise<R>,
  condicion: (r: R) => boolean,
  opciones: OpcionesEspera,
): Promise<R> {
  const { plazoMs, intervaloMs, estado = 200, descripcion = 'la condición' } = opciones;
  const inicio = Date.now();
  let lecturas = 0;
  for (;;) {
    const r = await leer();
    lecturas++;
    if (r.estado !== estado) {
      const codigo = (r.cuerpo as { codigo?: unknown } | null | undefined)?.codigo;
      throw new Error(
        `Esperando ${descripcion}: estado HTTP inesperado ${r.estado} (se esperaba ${estado})` +
          `${codigo === undefined ? '' : `, código ${String(codigo)}`}, en la lectura ${lecturas}.`,
      );
    }
    if (condicion(r)) return r;
    if (Date.now() - inicio + intervaloMs > plazoMs) {
      throw new Error(`Esperando ${descripcion}: no se cumplió en el plazo de ${plazoMs} ms (${lecturas} lecturas).`);
    }
    await dormir(intervaloMs);
  }
}
