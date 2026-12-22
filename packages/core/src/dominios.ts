// Dominios_Permitidos y reglas del auto-registro de estudiantes (Req. 2.2, 2.5, 2.11, 2.13, 17.3).
// Las usan el Disparador_Preregistro, el Disparador_Postconfirmacion y la Identidad_Local, para
// que AWS y el Entorno_Local acepten y rechacen exactamente los mismos registros.
import { ErrorPasate } from './errores';
import type { RegistroCuenta, Universidad } from './tipos';

/** Dominios de correo aceptados en el registro del MVP: solo dominios demo. */
export const DOMINIOS_PERMITIDOS: Readonly<Record<string, Universidad>> = Object.freeze({
  'espol.demo.test': 'ESPOL',
  'ug.demo.test': 'UG',
  'ucsg.demo.test': 'UCSG',
});

/** Tope_Registros por defecto: Cuentas que pueden crearse por registro. */
export const TOPE_REGISTROS_POR_DEFECTO = 300;

/** Lista legible de dominios, p. ej. `@espol.demo.test, @ug.demo.test o @ucsg.demo.test`. */
export function listaDominiosPermitidos(): string {
  const dominios = Object.keys(DOMINIOS_PERMITIDOS).map((d) => `@${d}`);
  if (dominios.length <= 1) return dominios.join('');
  return `${dominios.slice(0, -1).join(', ')} o ${dominios[dominios.length - 1]}`;
}

export const MENSAJE_DOMINIO_NO_PERMITIDO = `Usa un correo ${listaDominiosPermitidos()}.`;
export const MENSAJE_TOPE_REGISTROS = 'El cupo de cuentas de la demo está agotado.';

/** Rechazo de un registro cuyo correo ya pertenece a una Cuenta (Req. 2.6). */
export const CODIGO_CORREO_EXISTENTE = 'CORREO_EXISTENTE';
export const MENSAJE_CORREO_EXISTENTE = 'Este correo ya tiene una cuenta.';

/** Normaliza un correo para compararlo y guardarlo: sin espacios en los extremos y en minúsculas. */
export function normalizarCorreo(correo: string): string {
  return correo.trim().toLowerCase();
}

/**
 * Universidad asociada al dominio del correo, o `null` si el dominio no está en los
 * Dominios_Permitidos. Exige exactamente una `@`, parte local no vacía, ningún espacio ni
 * carácter de control, y compara el dominio completo (sin subdominios ni sufijos).
 */
export function universidadDeCorreo(correo: string): Universidad | null {
  const normalizado = normalizarCorreo(correo);
  // Sin espacios ni caracteres de control (U+0000–U+001F, U+007F) en la dirección.
  if (/[\s\u0000-\u001f\u007f]/.test(normalizado)) return null;
  const partes = normalizado.split('@');
  if (partes.length !== 2) return null;
  const [local, dominio] = partes as [string, string];
  if (local.length === 0 || dominio.length === 0) return null;
  // `Object.hasOwn` evita aceptar claves heredadas como `constructor` o `__proto__`.
  return Object.hasOwn(DOMINIOS_PERMITIDOS, dominio) ? (DOMINIOS_PERMITIDOS[dominio] ?? null) : null;
}

/**
 * Correos de las Cuentas_Demo que carga el Demo_Seed, por clave estable de cuenta. Es la única
 * fuente de estos correos: `scripts/datos-demo.ts` los toma de aquí.
 *
 * Están reservados (revisión de Codex 9.7): si alguien se registrara por autoservicio con el
 * correo de una organizadora antes de la primera carga, el seed encontraría ese usuario en
 * Cognito y podría darle a su `sub` el Rol ORGANIZADOR. El Disparador_Preregistro y la
 * Identidad_Local rechazan estos correos en el auto-registro; solo el seed
 * (`PreSignUp_AdminCreateUser`) puede crearlos.
 */
export const CORREOS_CUENTAS_DEMO = Object.freeze({
  orgEspol: 'valeria.ortiz@espol.demo.test',
  orgUg: 'andres.villacis@ug.demo.test',
  orgUcsg: 'paula.jaramillo@ucsg.demo.test',
  estEspol1: 'mateo.cedeno@espol.demo.test',
  estEspol2: 'camila.zambrano@espol.demo.test',
  estUg1: 'lucia.mendoza@ug.demo.test',
  estUg2: 'diego.alvarado@ug.demo.test',
  estUcsg1: 'sofia.rivadeneira@ucsg.demo.test',
  estUcsg2: 'joaquin.salazar@ucsg.demo.test',
} as const);

export type ClaveCuentaDemo = keyof typeof CORREOS_CUENTAS_DEMO;

/** Conjunto de correos reservados, ya normalizados. */
export const CORREOS_DEMO_RESERVADOS: ReadonlySet<string> = new Set(
  Object.values(CORREOS_CUENTAS_DEMO).map((c) => c.trim().toLowerCase()),
);

/** `true` si el correo, normalizado, es el de una Cuenta_Demo. */
export function esCorreoDemoReservado(correo: string): boolean {
  return CORREOS_DEMO_RESERVADOS.has(normalizarCorreo(correo));
}

export const MENSAJE_CORREO_RESERVADO = 'Este correo está reservado para una cuenta de demostración. Usa otro correo.';

/** Motivos de rechazo del correo de un auto-registro. */
export type CodigoRechazoCorreo = 'DOMINIO_NO_PERMITIDO' | 'CORREO_RESERVADO';

export type ResultadoCorreoAutoRegistro =
  | { ok: true; universidad: Universidad }
  | { ok: false; codigo: CodigoRechazoCorreo; mensaje: string };

export type ResultadoAutoRegistro =
  | { ok: true; universidad: Universidad }
  | { ok: false; codigo: CodigoRechazoCorreo | 'TOPE_REGISTROS'; mensaje: string };

/**
 * Comprobaciones del correo de un auto-registro que no dependen del Tope_Registros: dominio en
 * los Dominios_Permitidos y correo no reservado para una Cuenta_Demo. El
 * Disparador_Preregistro las ejecuta antes de reservar la plaza, para no gastar plazas en
 * registros que se iban a rechazar de todos modos.
 */
export function validarCorreoAutoRegistro(correo: string): ResultadoCorreoAutoRegistro {
  const universidad = universidadDeCorreo(correo);
  if (universidad === null) {
    return { ok: false, codigo: 'DOMINIO_NO_PERMITIDO', mensaje: MENSAJE_DOMINIO_NO_PERMITIDO };
  }
  if (esCorreoDemoReservado(correo)) {
    return { ok: false, codigo: 'CORREO_RESERVADO', mensaje: MENSAJE_CORREO_RESERVADO };
  }
  return { ok: true, universidad };
}

/**
 * `true` si con `contadorActual` Cuentas creadas por registro todavía cabe una más bajo `tope`
 * (Req. 2.13): `contadorActual < tope`. Un contador inválido o negativo cuenta como 0; un tope
 * que no es un entero ≥ 0 se trata como alcanzado (falla cerrado).
 */
export function quedaPlazaRegistro(contadorActual: number, tope: number): boolean {
  const contador = Number.isFinite(contadorActual) && contadorActual > 0 ? contadorActual : 0;
  return Number.isSafeInteger(tope) && tope >= 0 && contador < tope;
}

/**
 * Decide si se admite un auto-registro: primero el correo ({@link validarCorreoAutoRegistro}) y
 * después el Tope_Registros ({@link quedaPlazaRegistro}). Es una decisión pura sobre un contador
 * leído: quien la use para admitir debe consumir la plaza de forma atómica (como hace el
 * Disparador_Preregistro con un `UpdateItem` condicional), o dos altas simultáneas podrían
 * superar el tope.
 */
export function validarAutoRegistro(correo: string, contadorActual: number, tope: number): ResultadoAutoRegistro {
  const correoValido = validarCorreoAutoRegistro(correo);
  if (!correoValido.ok) return correoValido;
  if (!quedaPlazaRegistro(contadorActual, tope)) {
    return { ok: false, codigo: 'TOPE_REGISTROS', mensaje: MENSAJE_TOPE_REGISTROS };
  }
  return correoValido;
}

/**
 * Interpreta `PASATE_TOPE_REGISTROS`: vacío o ausente → 300; un entero ≥ 0 → ese valor.
 * Cualquier otro valor es un error de configuración y lanza.
 */
export function interpretarTopeRegistros(valor: string | undefined): number {
  const texto = valor?.trim() ?? '';
  if (texto === '') return TOPE_REGISTROS_POR_DEFECTO;
  if (!/^\d+$/.test(texto)) throw new Error('PASATE_TOPE_REGISTROS debe ser un entero mayor o igual a 0.');
  const tope = Number(texto);
  if (!Number.isSafeInteger(tope)) throw new Error('PASATE_TOPE_REGISTROS debe ser un entero mayor o igual a 0.');
  return tope;
}

/**
 * Registro_Cuenta de una Cuenta creada por registro: siempre Rol ESTUDIANTE (Req. 2.11), con la
 * Universidad del dominio del correo (Req. 2.5), sin Club y sin perfil adicional.
 * Lanza `DOMINIO_NO_PERMITIDO` si el dominio no está en los Dominios_Permitidos.
 */
export function registroDesdeAutoRegistro(
  sub: string,
  correo: string,
  nombre: string,
  apellido: string,
): RegistroCuenta {
  const universidad = universidadDeCorreo(correo);
  if (universidad === null) {
    throw new ErrorPasate('DOMINIO_NO_PERMITIDO', 400, MENSAJE_DOMINIO_NO_PERMITIDO, [
      { campo: 'correo', mensaje: MENSAJE_DOMINIO_NO_PERMITIDO },
    ]);
  }
  return {
    sub,
    universidad,
    rol: 'ESTUDIANTE',
    correo: normalizarCorreo(correo),
    nombre: nombre.trim(),
    apellido: apellido.trim(),
    intereses: [],
    esDemo: false,
    creadoPorRegistro: true,
  };
}
