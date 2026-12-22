import * as z from 'zod';
import { LONGITUD_MAX_CONTRASENA, LONGITUD_MIN_CONTRASENA } from './contrasena';
import { esFechaLocalValida, esHoraLocalValida, intentarInstanteDesdeLocal } from './tiempo';
import {
  MODALIDADES,
  POLITICAS,
  UNIVERSIDADES,
  type CampoError,
  type Evento,
  type Rol,
  type Universidad,
} from './tipos';

// ---------------------------------------------------------------------------
// Errores por campo
// ---------------------------------------------------------------------------

/**
 * Convierte un error de zod en la lista `campos` de la Respuesta_Error: un error por campo
 * (el primero), usando el primer segmento de la ruta como nombre de campo. `alias` permite
 * renombrar campos del formulario (por ejemplo `fecha` → `inicio`).
 */
export function aErroresDeCampo(
  error: z.core.$ZodError,
  alias: Readonly<Record<string, string>> = {},
): CampoError[] {
  const vistos = new Set<string>();
  const campos: CampoError[] = [];
  for (const issue of error.issues) {
    const primero = issue.path[0];
    const nombre = typeof primero === 'string' || typeof primero === 'number' ? String(primero) : 'formulario';
    const campo = alias[nombre] ?? nombre;
    if (vistos.has(campo)) continue;
    vistos.add(campo);
    campos.push({ campo, mensaje: issue.message });
  }
  return campos;
}

// ---------------------------------------------------------------------------
// Utilidades
// ---------------------------------------------------------------------------

/** Prefijo literal exigido: el esquema (sin distinguir mayúsculas) seguido de `//`. */
const PREFIJO_HTTPS = /^https:\/\//i;

/**
 * Devuelve la URL https absoluta normalizada (`new URL(valor).href`) o `null` si el valor
 * no empieza literalmente con `https://` o no tiene host. Exigir el prefijo evita formas
 * como `https:meet.demo.test/sala`, que un navegador resuelve como ruta relativa del sitio.
 */
export function normalizarUrlHttps(valor: string): string | null {
  if (!PREFIJO_HTTPS.test(valor)) return null;
  try {
    const url = new URL(valor);
    if (url.protocol !== 'https:' || url.hostname.length === 0) return null;
    return url.href;
  } catch {
    return null;
  }
}

/** URL absoluta que empieza con `https://` y tiene host. */
export function esUrlHttps(valor: string): boolean {
  return normalizarUrlHttps(valor) !== null;
}

// ---------------------------------------------------------------------------
// Evento nuevo (Req. 6.3–6.17)
// ---------------------------------------------------------------------------

const MSG = {
  titulo: {
    tipo: 'El título es obligatorio.',
    min: 'El título debe tener al menos 3 caracteres.',
    max: 'El título no puede superar 120 caracteres.',
  },
  descripcion: {
    tipo: 'La descripción es obligatoria.',
    min: 'La descripción debe tener al menos 10 caracteres.',
    max: 'La descripción no puede superar 2000 caracteres.',
  },
  facilitador: {
    tipo: 'Indica el nombre del facilitador.',
    nombre: 'El nombre del facilitador debe tener entre 2 y 80 caracteres.',
    resena: 'La reseña del facilitador no puede superar 280 caracteres.',
  },
  fecha: 'Ingresa una fecha válida (AAAA-MM-DD).',
  horaInicio: 'Ingresa una hora de inicio válida (HH:mm).',
  horaFin: 'Ingresa una hora de fin válida (HH:mm).',
  inicioPasado: 'El inicio debe ser posterior al momento actual.',
  finAntes: 'La hora de fin debe ser posterior a la hora de inicio.',
  modalidad: 'Elige una modalidad: presencial, virtual o híbrida.',
  sede: 'Indica el lugar de la sede para eventos presenciales o híbridos.',
  sedeLargo: 'El campus o el lugar de la sede son demasiado largos.',
  enlace: 'Ingresa un enlace https válido para eventos virtuales o híbridos.',
  instruccionesFaltan: 'Escribe instrucciones para visitantes: cómo llegar, entrar al campus y qué llevar.',
  instruccionesMax: 'Las instrucciones no pueden superar 1000 caracteres.',
  aforo: 'El aforo debe ser un número entero entre 1 y 500.',
  politica: 'Elige una política de inscripción válida.',
  cupoSoloPropia: 'Con inscripción solo para tu universidad, el cupo externo debe ser 0.',
  cupoRango: 'El cupo externo debe ser un número entero entre 1 y el aforo.',
  invitadasTipo: 'Las universidades invitadas deben ser una lista.',
  invitadasValor: 'Universidad invitada no válida: debe ser ESPOL, UG o UCSG.',
  invitadasVacias: 'Elige al menos una universidad invitada.',
  invitadasPropia: 'Las universidades invitadas no pueden incluir a tu propia universidad.',
} as const;

/**
 * Esquema del formulario de publicación. Valida cada campo por separado; las reglas que
 * cruzan campos, dependen del momento actual o de la Universidad_Anfitriona están en
 * `validarEventoNuevo`. Las claves desconocidas se descartan (`.strip()`).
 */
export const EsquemaEventoNuevo = z
  .object({
    titulo: z.string({ error: MSG.titulo.tipo }).trim().min(1, MSG.titulo.tipo).min(3, MSG.titulo.min).max(120, MSG.titulo.max),
    descripcion: z
      .string({ error: MSG.descripcion.tipo })
      .trim()
      .min(10, MSG.descripcion.min)
      .max(2000, MSG.descripcion.max),
    facilitador: z
      .object(
        {
          nombre: z.string({ error: MSG.facilitador.nombre }).trim().min(2, MSG.facilitador.nombre).max(80, MSG.facilitador.nombre),
          resena: z.string({ error: MSG.facilitador.resena }).trim().max(280, MSG.facilitador.resena).default(''),
        },
        { error: MSG.facilitador.tipo },
      )
      .strip(),
    fecha: z.string({ error: MSG.fecha }).trim(),
    horaInicio: z.string({ error: MSG.horaInicio }).trim(),
    horaFin: z.string({ error: MSG.horaFin }).trim(),
    modalidad: z.enum(MODALIDADES, { error: MSG.modalidad }),
    sede: z
      .object(
        {
          campus: z.string({ error: MSG.sede }).trim().max(120, MSG.sedeLargo).default(''),
          lugar: z.string({ error: MSG.sede }).trim().max(200, MSG.sedeLargo).default(''),
        },
        { error: MSG.sede },
      )
      .strip()
      .optional(),
    enlaceAcceso: z.string({ error: MSG.enlace }).trim().max(2000, MSG.enlace).optional(),
    instrucciones: z.string({ error: MSG.instruccionesFaltan }).trim().max(1000, MSG.instruccionesMax).default(''),
    aforo: z.number({ error: MSG.aforo }).int(MSG.aforo).min(1, MSG.aforo).max(500, MSG.aforo),
    politica: z.enum(POLITICAS, { error: MSG.politica }),
    invitadas: z.array(z.enum(UNIVERSIDADES, { error: MSG.invitadasValor }), { error: MSG.invitadasTipo }).default([]),
    cupoExterno: z.number({ error: MSG.cupoRango }).int(MSG.cupoRango),
  })
  .strip();

export type EntradaEventoNuevo = z.input<typeof EsquemaEventoNuevo>;

/** Evento validado y normalizado, listo para que la API le asigne id, club y `esDemo`. */
export type DatosEventoNuevo = Omit<Evento, 'id' | 'clubId' | 'esDemo'>;

export type ResultadoValidacion<T> = { ok: true; datos: T } | { ok: false; campos: CampoError[] };

/** Nombres estables de los campos del formulario en `campos`. */
const ALIAS_EVENTO: Readonly<Record<string, string>> = {
  fecha: 'inicio',
  horaInicio: 'inicio',
  horaFin: 'fin',
};

/** Esquema con las reglas que dependen de la Universidad_Anfitriona y del momento actual. */
export function esquemaEventoNuevoEn(universidadAnfitriona: Universidad, ahora: Date) {
  return EsquemaEventoNuevo.superRefine((d, ctx) => {
    const error = (path: string, message: string) => ctx.addIssue({ code: 'custom', path: [path], message });

    // Fecha y horas (Req. 6.6, 6.7, 6.8): se interpretan en Zona_Horaria_Guayaquil.
    if (!esFechaLocalValida(d.fecha)) error('fecha', MSG.fecha);
    else {
      if (!esHoraLocalValida(d.horaInicio)) error('horaInicio', MSG.horaInicio);
      if (!esHoraLocalValida(d.horaFin)) error('horaFin', MSG.horaFin);
    }
    const inicio = intentarInstanteDesdeLocal(d.fecha, d.horaInicio);
    const fin = intentarInstanteDesdeLocal(d.fecha, d.horaFin);
    if (inicio !== null && inicio.getTime() <= ahora.getTime()) error('inicio', MSG.inicioPasado);
    if (inicio !== null && fin !== null && fin.getTime() <= inicio.getTime()) error('fin', MSG.finAntes);

    // Sede y enlace según la Modalidad (Req. 6.9, 6.10).
    if (d.modalidad !== 'VIRTUAL' && !d.sede?.lugar) error('sede', MSG.sede);
    if (d.modalidad !== 'PRESENCIAL' && !(d.enlaceAcceso && esUrlHttps(d.enlaceAcceso))) error('enlaceAcceso', MSG.enlace);

    // Cupo externo según la Politica_Inscripcion (Req. 6.12, 6.13).
    if (d.politica === 'SOLO_PROPIA') {
      if (d.cupoExterno !== 0) error('cupoExterno', MSG.cupoSoloPropia);
    } else if (d.cupoExterno < 1 || d.cupoExterno > d.aforo) {
      error('cupoExterno', MSG.cupoRango);
    }

    // Universidades invitadas (Req. 6.14).
    if (d.politica === 'INVITADAS') {
      if (d.invitadas.length === 0) error('invitadas', MSG.invitadasVacias);
      else if (d.invitadas.includes(universidadAnfitriona)) error('invitadas', MSG.invitadasPropia);
    }

    // Instrucciones para visitantes (Req. 6.15; el máximo de 6.16 está en el esquema).
    if (d.politica !== 'SOLO_PROPIA' && d.instrucciones.length === 0) error('instrucciones', MSG.instruccionesFaltan);
  });
}

/**
 * Valida el formulario de publicación (Req. 6.3–6.17) y devuelve el evento normalizado o
 * la lista de errores por campo. Es pura: recibe el momento actual como parámetro.
 */
export function validarEventoNuevo(
  datos: unknown,
  universidadAnfitriona: Universidad,
  ahora: Date,
): ResultadoValidacion<DatosEventoNuevo> {
  const r = esquemaEventoNuevoEn(universidadAnfitriona, ahora).safeParse(datos);
  if (!r.success) return { ok: false, campos: aErroresDeCampo(r.error, ALIAS_EVENTO) };

  const d = r.data;
  // Las reglas ya garantizaron que la fecha y las horas son válidas.
  const inicio = intentarInstanteDesdeLocal(d.fecha, d.horaInicio) as Date;
  const fin = intentarInstanteDesdeLocal(d.fecha, d.horaFin) as Date;
  const conSede = d.modalidad !== 'VIRTUAL';
  const conEnlace = d.modalidad !== 'PRESENCIAL';
  // Se guarda la forma absoluta normalizada para que el destino no cambie al abrirlo.
  const enlaceAcceso = conEnlace && d.enlaceAcceso ? normalizarUrlHttps(d.enlaceAcceso) : null;

  const evento: DatosEventoNuevo = {
    titulo: d.titulo,
    descripcion: d.descripcion,
    facilitador: { nombre: d.facilitador.nombre, resena: d.facilitador.resena },
    inicio,
    fin,
    modalidad: d.modalidad,
    ...(conSede && d.sede ? { sede: { campus: d.sede.campus, lugar: d.sede.lugar } } : {}),
    ...(enlaceAcceso ? { enlaceAcceso } : {}),
    instrucciones: d.instrucciones,
    aforo: d.aforo,
    politica: d.politica,
    invitadas: d.politica === 'INVITADAS' ? [...new Set(d.invitadas)] : [],
    cupoExterno: d.cupoExterno,
    universidadAnfitriona,
  };
  return { ok: true, datos: evento };
}

// ---------------------------------------------------------------------------
// Registro de estudiantes y perfil (Req. 2.7, 2.8, 3.5–3.7)
// ---------------------------------------------------------------------------

export const MENSAJES_REGISTRO = {
  correo: 'Ingresa tu correo.',
  correoLargo: 'El correo no puede superar 254 caracteres.',
  contrasena: 'Ingresa una contraseña.',
  contrasenaMin: `La contraseña debe tener al menos ${LONGITUD_MIN_CONTRASENA} caracteres.`,
  contrasenaMax: `La contraseña no puede superar ${LONGITUD_MAX_CONTRASENA} caracteres.`,
  contrasenaMinuscula: 'La contraseña debe incluir al menos una letra minúscula.',
  contrasenaNumero: 'La contraseña debe incluir al menos un número.',
  contrasenaEspacios: 'La contraseña no puede contener espacios.',
  nombre: 'El nombre debe tener entre 1 y 60 caracteres.',
  apellido: 'El apellido debe tener entre 1 y 60 caracteres.',
  carrera: 'La carrera debe tener entre 2 y 80 caracteres.',
  semestre: 'El semestre debe ser un número entero entre 1 y 12.',
} as const;

const M = MENSAJES_REGISTRO;

/** Nombre y apellido: 1–60 caracteres sin espacios en los extremos (Req. 2.8). */
const campoNombre = z.string({ error: M.nombre }).trim().min(1, M.nombre).max(60, M.nombre);
const campoApellido = z.string({ error: M.apellido }).trim().min(1, M.apellido).max(60, M.apellido);

/** Carrera del Perfil_Usuario: 2–80 caracteres sin espacios en los extremos (Req. 2.8). */
const campoCarrera = z.string({ error: M.carrera }).trim().min(2, M.carrera).max(80, M.carrera);

/** Semestre del Perfil_Usuario: entero entre 1 y 12 (Req. 2.8). */
const campoSemestre = z.number({ error: M.semestre }).int(M.semestre).min(1, M.semestre).max(12, M.semestre);

/**
 * Contraseña con la misma política que el User Pool (Req. 2.7): 10–256 caracteres, al menos una
 * letra minúscula y un número. Además se rechazan los espacios, que Cognito no admite en los
 * extremos; así una contraseña aceptada aquí también la acepta Cognito.
 */
const campoContrasena = z
  .string({ error: M.contrasena })
  .min(1, M.contrasena)
  .min(LONGITUD_MIN_CONTRASENA, M.contrasenaMin)
  .max(LONGITUD_MAX_CONTRASENA, M.contrasenaMax)
  .regex(/[a-z]/, M.contrasenaMinuscula)
  .regex(/[0-9]/, M.contrasenaNumero)
  .refine((c) => !/\s/.test(c), M.contrasenaEspacios);

/**
 * Formulario de registro de estudiantes (Req. 2.1, 2.7, 2.8). Lo usan la pantalla `/registro`
 * antes de enviar y la ruta `POST /local/auth/registro` de la Identidad_Local. El correo solo se
 * exige no vacío: el dominio lo decide `validarCorreoAutoRegistro` (`DOMINIO_NO_PERMITIDO`), igual
 * que el Disparador_Preregistro. Las claves desconocidas (p. ej. `universidad` o `rol`) se descartan.
 */
export const EsquemaRegistro = z
  .object({
    correo: z.string({ error: M.correo }).trim().min(1, M.correo).max(254, M.correoLargo),
    contrasena: campoContrasena,
    nombre: campoNombre,
    apellido: campoApellido,
    carrera: campoCarrera,
    semestre: campoSemestre,
  })
  .strip();

export type EntradaRegistro = z.input<typeof EsquemaRegistro>;
export type DatosRegistro = z.output<typeof EsquemaRegistro>;

/** Valida el formulario de registro y devuelve los datos normalizados o los errores por campo. */
export function validarRegistro(datos: unknown): ResultadoValidacion<DatosRegistro> {
  const r = EsquemaRegistro.safeParse(datos);
  return r.success ? { ok: true, datos: r.data } : { ok: false, campos: aErroresDeCampo(r.error) };
}

/** Límites del Perfil_Usuario del Estudiante (Req. 3.7). */
export const MAX_INTERESES = 5;
export const MAX_LONGITUD_INTERES = 30;
export const MAX_LONGITUD_PRESENTACION = 280;

export const MENSAJES_PERFIL = {
  interesesTipo: 'Los intereses deben ser una lista de textos.',
  interesesMax: `Puedes indicar hasta ${MAX_INTERESES} intereses.`,
  interes: `Cada interés debe tener entre 1 y ${MAX_LONGITUD_INTERES} caracteres.`,
  interesesDuplicados: 'No repitas intereses.',
  presentacion: `La presentación no puede superar ${MAX_LONGITUD_PRESENTACION} caracteres.`,
} as const;

const MP = MENSAJES_PERFIL;

/**
 * Clave para detectar intereses repetidos: sin espacios en los extremos, sin distinguir mayúsculas
 * y en forma NFC, para que "Robótica" escrito con tilde compuesta o precompuesta cuente igual.
 */
export const claveInteres = (interes: string) => interes.trim().normalize('NFC').toLocaleLowerCase('es');

/** Intereses: hasta 5 textos de 1–30 caracteres, recortados y sin repetir (Req. 3.7). */
const campoIntereses = z
  .array(z.string({ error: MP.interes }).trim().min(1, MP.interes).max(MAX_LONGITUD_INTERES, MP.interes), {
    error: MP.interesesTipo,
  })
  .max(MAX_INTERESES, MP.interesesMax)
  .refine((lista) => new Set(lista.map(claveInteres)).size === lista.length, MP.interesesDuplicados);

/** Presentación breve: hasta 280 caracteres; vacía la borra (Req. 3.7). */
const campoPresentacion = z.string({ error: MP.presentacion }).trim().max(MAX_LONGITUD_PRESENTACION, MP.presentacion);

/**
 * Cambios del Perfil_Usuario de un Estudiante (`PUT /yo/perfil`, Req. 3.2, 3.5, 3.7). Cada campo es
 * opcional: solo se modifican los que llegan. Correo, Universidad, Rol y Club no son campos del
 * esquema, así que se descartan sin modificarlos (Req. 3.6).
 */
export const EsquemaPerfilEstudiante = z
  .object({
    nombre: campoNombre.optional(),
    apellido: campoApellido.optional(),
    carrera: campoCarrera.optional(),
    semestre: campoSemestre.optional(),
    intereses: campoIntereses.optional(),
    presentacion: campoPresentacion.optional(),
  })
  .strip();

/**
 * Cambios del Perfil_Usuario de un Organizador (Req. 3.3): solo nombre y apellido. Los campos del
 * Estudiante (carrera, semestre, intereses, presentación) se descartan igual que correo,
 * Universidad, Rol y Club (Req. 3.6).
 */
export const EsquemaPerfilOrganizador = z
  .object({
    nombre: campoNombre.optional(),
    apellido: campoApellido.optional(),
  })
  .strip();

/** Cambios validados de un Perfil_Usuario; solo contienen campos editables por su titular. */
export type CambiosPerfil = {
  nombre?: string;
  apellido?: string;
  carrera?: string;
  semestre?: number;
  intereses?: string[];
  presentacion?: string;
};

export type EntradaPerfilEstudiante = z.input<typeof EsquemaPerfilEstudiante>;

/** Esquema de edición del Perfil_Usuario según el Rol del Registro_Cuenta. */
export function esquemaPerfilPara(rol: Rol): z.ZodType<CambiosPerfil> {
  return rol === 'ESTUDIANTE' ? EsquemaPerfilEstudiante : EsquemaPerfilOrganizador;
}

/** Valida los cambios del Perfil_Usuario para el Rol indicado. */
export function validarCambiosPerfil(datos: unknown, rol: Rol): ResultadoValidacion<CambiosPerfil> {
  const r = esquemaPerfilPara(rol).safeParse(datos);
  return r.success ? { ok: true, datos: r.data } : { ok: false, campos: aErroresDeCampo(r.error) };
}
