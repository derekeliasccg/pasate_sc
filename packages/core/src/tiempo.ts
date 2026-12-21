// Zona_Horaria_Guayaquil: UTC-5 fijo, sin horario de verano (Req. 6.8, 15.4).
// Todo se calcula con aritmética UTC para no depender de la zona del sistema ni de los datos de ICU.

const DESFASE_MS = 5 * 60 * 60 * 1000;

const RE_FECHA = /^(\d{4})-(\d{2})-(\d{2})$/;
const RE_HORA = /^([01]\d|2[0-3]):([0-5]\d)$/;

const DIAS = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'] as const;
const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'] as const;

function dos(n: number): string {
  return String(n).padStart(2, '0');
}

/** Convierte una fecha `YYYY-MM-DD` y una hora `HH:mm` de Guayaquil en un instante, o `null` si no son válidas. */
export function intentarInstanteDesdeLocal(fecha: string, hora: string): Date | null {
  const f = RE_FECHA.exec(fecha);
  const h = RE_HORA.exec(hora);
  if (!f || !h) return null;
  const anio = Number(f[1]);
  const mes = Number(f[2]);
  const dia = Number(f[3]);
  const utc = new Date(0);
  // setUTCFullYear evita que Date.UTC interprete los años 0–99 como 1900–1999.
  utc.setUTCFullYear(anio, mes - 1, dia);
  utc.setUTCHours(Number(h[1]), Number(h[2]), 0, 0);
  if (utc.getUTCFullYear() !== anio || utc.getUTCMonth() !== mes - 1 || utc.getUTCDate() !== dia) {
    return null; // p. ej. 2026-02-30
  }
  return new Date(utc.getTime() + DESFASE_MS);
}

export function esFechaLocalValida(fecha: string): boolean {
  return intentarInstanteDesdeLocal(fecha, '00:00') !== null;
}

export function esHoraLocalValida(hora: string): boolean {
  return RE_HORA.test(hora);
}

/** Instante correspondiente a una fecha y hora de Guayaquil. Lanza `RangeError` si no son válidas. */
export function instanteDesdeLocal(fecha: string, hora: string): Date {
  const instante = intentarInstanteDesdeLocal(fecha, hora);
  if (!instante) throw new RangeError(`Fecha u hora local no válida: ${fecha} ${hora}`);
  return instante;
}

function aLocal(instante: Date): Date {
  const ms = instante.getTime();
  if (Number.isNaN(ms)) throw new RangeError('Instante no válido');
  return new Date(ms - DESFASE_MS);
}

/** Fecha `YYYY-MM-DD` y hora `HH:mm` de un instante en Guayaquil (truncado al minuto). */
export function partesLocales(instante: Date): { fecha: string; hora: string } {
  const l = aLocal(instante);
  return {
    fecha: `${String(l.getUTCFullYear()).padStart(4, '0')}-${dos(l.getUTCMonth() + 1)}-${dos(l.getUTCDate())}`,
    hora: `${dos(l.getUTCHours())}:${dos(l.getUTCMinutes())}`,
  };
}

/** Texto legible en español, en hora de Guayaquil: `lun 21 dic 2026, 10:00`. */
export function formatearFechaHora(instante: Date): string {
  const l = aLocal(instante);
  const dia = DIAS[l.getUTCDay()] ?? '';
  const mes = MESES[l.getUTCMonth()] ?? '';
  return `${dia} ${l.getUTCDate()} ${mes} ${l.getUTCFullYear()}, ${dos(l.getUTCHours())}:${dos(l.getUTCMinutes())}`;
}
