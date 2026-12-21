// Conteos del Panel_Organizador, partición de Mis eventos y proyección mínima del estudiante
// (Req. 3.9, 11.1, 11.2, 12.3–12.8). Funciones puras: el momento actual llega como parámetro.
import { clasificar } from './elegibilidad';
import { UNIVERSIDADES, type Evento, type RegistroCuenta, type Reserva, type Universidad } from './tipos';

export interface ConteoReservas {
  reservas: number;
  asistencias: number;
}

/**
 * Conteos de un Evento o de un conjunto de Eventos. Los tres valores externos van separados
 * (Req. 12.1); `porUniversidad` es el desglose por Universidad del estudiante, solo de externas
 * (Req. 12.2, 12.7); `internas` va aparte y no se suma a los externos (Req. 12.3).
 */
export interface ConteosEvento {
  ofrecidos: number;
  reservasExternas: number;
  asistenciasExternas: number;
  porUniversidad: Record<Universidad, ConteoReservas>;
  internas: ConteoReservas;
}

type EventoConteo = Pick<Evento, 'id' | 'cupoExterno' | 'universidadAnfitriona'>;
type ReservaConteo = Pick<Reserva, 'eventoId' | 'universidadEstudiante' | 'asistenciaEn'>;

function desgloseVacio(): Record<Universidad, ConteoReservas> {
  const desglose = {} as Record<Universidad, ConteoReservas>;
  for (const u of UNIVERSIDADES) desglose[u] = { reservas: 0, asistencias: 0 };
  return desglose;
}

function conteosVacios(): ConteosEvento {
  return { ofrecidos: 0, reservasExternas: 0, asistenciasExternas: 0, porUniversidad: desgloseVacio(), internas: { reservas: 0, asistencias: 0 } };
}

/**
 * Conteos de un Evento a partir de sus Reservas guardadas (Req. 12.5).
 *
 * - `ofrecidos` es el Cupo_Externo configurado, sin restar Reservas (Req. 12.4).
 * - Solo cuenta las Reservas cuyo `eventoId` es el del Evento; las de otros Eventos se ignoran.
 * - Interna o externa se decide con `clasificar(universidadEstudiante, evento.universidadAnfitriona)`,
 *   no con `reserva.tipo`: la Universidad del estudiante copiada en la Reserva y la anfitriona del
 *   Evento son la fuente, así una Reserva nunca se cuenta en la bolsa equivocada.
 * - Una Reserva tiene Asistencia si `asistenciaEn` está presente.
 * - `porUniversidad` siempre trae las tres Universidades; la anfitriona queda en 0 porque sus
 *   estudiantes son internos.
 */
export function calcularConteosEvento(evento: EventoConteo, reservas: readonly ReservaConteo[]): ConteosEvento {
  const conteos = conteosVacios();
  conteos.ofrecidos = evento.cupoExterno;
  for (const r of reservas) {
    if (r.eventoId !== evento.id) continue;
    const asistio = r.asistenciaEn !== undefined;
    if (clasificar(r.universidadEstudiante, evento.universidadAnfitriona) === 'INTERNA') {
      conteos.internas.reservas += 1;
      if (asistio) conteos.internas.asistencias += 1;
      continue;
    }
    const fila = conteos.porUniversidad[r.universidadEstudiante];
    conteos.reservasExternas += 1;
    fila.reservas += 1;
    if (asistio) {
      conteos.asistenciasExternas += 1;
      fila.asistencias += 1;
    }
  }
  return conteos;
}

/** Suma campo a campo de los conteos de varios Eventos, para el resumen del Club (Req. 12.8). Lista vacía → todo 0. */
export function sumarConteos(lista: readonly ConteosEvento[]): ConteosEvento {
  const total = conteosVacios();
  for (const c of lista) {
    total.ofrecidos += c.ofrecidos;
    total.reservasExternas += c.reservasExternas;
    total.asistenciasExternas += c.asistenciasExternas;
    total.internas.reservas += c.internas.reservas;
    total.internas.asistencias += c.internas.asistencias;
    for (const u of UNIVERSIDADES) {
      total.porUniversidad[u].reservas += c.porUniversidad[u].reservas;
      total.porUniversidad[u].asistencias += c.porUniversidad[u].asistencias;
    }
  }
  return total;
}

type EventoMomento = Pick<Evento, 'id' | 'inicio' | 'fin'>;

/** Comparación por unidades de código: igual en cualquier entorno, sin depender del locale. */
const compararId = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/**
 * Separa los Eventos de Mis eventos (Req. 11.1). Próximo si `fin > ahora`, ordenado por `inicio`
 * ascendente; pasado si `fin <= ahora` (un Evento con `fin === ahora` ya terminó), ordenado por
 * `inicio` descendente. Desempate por `id` ascendente en ambos. No modifica la lista recibida.
 */
export function particionarPorMomento<T extends EventoMomento>(eventos: readonly T[], ahora: Date): { proximos: T[]; pasados: T[] } {
  const momento = ahora.getTime();
  const proximos = eventos
    .filter((e) => e.fin.getTime() > momento)
    .sort((a, b) => a.inicio.getTime() - b.inicio.getTime() || compararId(a.id, b.id));
  const pasados = eventos
    .filter((e) => e.fin.getTime() <= momento)
    .sort((a, b) => b.inicio.getTime() - a.inicio.getTime() || compararId(a.id, b.id));
  return { proximos, pasados };
}

export interface EstudianteParaOrganizador {
  nombre: string;
  apellido: string;
  universidad: Universidad;
  carrera: string;
}

/**
 * Datos del Estudiante que recibe el Organizador_Anfitrion (Req. 3.9, 11.2): exactamente nombre,
 * apellido, Universidad y carrera. Nunca correo, sub, intereses ni presentación. Si el registro no
 * tiene carrera, se devuelve `''` para que el tipo sea siempre `string` y la web no distinga casos.
 */
export function proyectarEstudianteParaOrganizador(
  registro: Pick<RegistroCuenta, 'nombre' | 'apellido' | 'universidad' | 'carrera'>,
): EstudianteParaOrganizador {
  return { nombre: registro.nombre, apellido: registro.apellido, universidad: registro.universidad, carrera: registro.carrera ?? '' };
}
