import * as z from 'zod';
import { esFechaLocalValida, esHoraLocalValida, intentarInstanteDesdeLocal } from './tiempo';
import {
  MODALIDADES,
  POLITICAS,
  UNIVERSIDADES,
  type CampoError,
  type Evento,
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
