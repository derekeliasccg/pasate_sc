// Configuración de la pila desde el contexto de CDK (`-c clave=valor` o `cdk.json`).
// Sin lecturas de la cuenta: `cdk synth` funciona sin credenciales.

/** Marcador para sintetizar sin `alertEmail`. El dominio `.invalid` nunca entrega correo (RFC 2606). */
export const CORREO_MARCADOR = 'alertas@pasate.invalid';

export interface ConfiguracionPasate {
  /** Valor de la etiqueta `Entorno` (por defecto `demo`). */
  entorno: string;
  /** Correo de las alarmas y del presupuesto. */
  alertEmail: string;
  /** `true` si no se indicó `alertEmail` y se usa {@link CORREO_MARCADOR}. */
  alertEmailEsMarcador: boolean;
  /** Monto mensual del presupuesto de AWS Budgets en USD (por defecto 5). */
  presupuestoUsd: number;
}

/** Lo mínimo de `Node` que se necesita para leer el contexto (facilita las pruebas). */
export interface LectorContexto {
  tryGetContext(clave: string): unknown;
}

const FORMATO_CORREO = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const FORMATO_ENTORNO = /^[A-Za-z0-9_-]{1,32}$/;

function texto(valor: unknown): string | undefined {
  if (valor === undefined || valor === null) return undefined;
  const t = String(valor).trim();
  return t === '' ? undefined : t;
}

/**
 * Lee y valida el contexto. `exigirAlertEmail=true` (lo pasa el script `deploy`) convierte la
 * falta de `alertEmail` en un error; sin él, se usa el marcador para que `synth` y las pruebas
 * funcionen sin datos personales.
 */
export function leerConfiguracion(contexto: LectorContexto): ConfiguracionPasate {
  const entorno = texto(contexto.tryGetContext('entorno')) ?? 'demo';
  if (!FORMATO_ENTORNO.test(entorno)) {
    throw new Error(`El contexto "entorno" debe tener de 1 a 32 letras, dígitos, "-" o "_"; se recibió "${entorno}".`);
  }

  const correo = texto(contexto.tryGetContext('alertEmail'));
  const exigir = texto(contexto.tryGetContext('exigirAlertEmail')) === 'true';
  if (correo !== undefined && !FORMATO_CORREO.test(correo)) {
    throw new Error('El contexto "alertEmail" no tiene formato de correo.');
  }
  if (correo === undefined && exigir) {
    throw new Error('Falta el contexto "alertEmail": el despliegue lo exige (npm run deploy -- -c alertEmail=<correo>).');
  }

  const crudo = texto(contexto.tryGetContext('presupuestoUsd'));
  const presupuestoUsd = crudo === undefined ? 5 : Number(crudo);
  if (!Number.isFinite(presupuestoUsd) || presupuestoUsd <= 0 || presupuestoUsd > 1000) {
    throw new Error(`El contexto "presupuestoUsd" debe ser un número mayor que 0 y hasta 1000; se recibió "${crudo}".`);
  }

  return {
    entorno,
    alertEmail: correo ?? CORREO_MARCADOR,
    alertEmailEsMarcador: correo === undefined,
    presupuestoUsd,
  };
}
