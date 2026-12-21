// Rutas de eventos: catálogo, ficha, publicación y reserva.
// Universidad, Rol y Club salen siempre de `c.var.cuenta` (Registro_Cuenta), nunca de la solicitud.
import { randomUUID } from 'node:crypto';
import type { Context, Hono } from 'hono';
import {
  errorDeValidacion,
  ErrorPasate,
  esUniversidad,
  ESTADO_HTTP_MOTIVO,
  evaluarElegibilidad,
  filtrarCatalogo,
  puedeVerEnlace,
  TEXTO_MOTIVO,
  UNIVERSIDADES,
  validarEventoNuevo,
  type Club,
  type Evento,
  type Motivo,
  type RegistroCuenta,
  type Reserva,
  type Universidad,
} from '@pasate/core';
import { exigirRol } from '../autorizacion';
import type { Dependencias, Entorno } from '../contexto';
import { leerJson } from '../http';
import { elegibilidadJson, enlaceParaReserva, eventoJson, type ElegibilidadJson } from '../presentacion';
import { esperarReintentoAleatorio, MAX_REINTENTOS_RESERVA } from '../reintentos';
import type { EventoConCupos, Repositorio } from '../repositorio/tipos';

/** Respuesta_Error de un Motivo_Restriccion: código, estado (Req. 8.10) y texto del Modulo_Reglas. */
function errorMotivo(motivo: Motivo, evento: Evento): ErrorPasate {
  return new ErrorPasate(motivo, ESTADO_HTTP_MOTIVO[motivo], TEXTO_MOTIVO[motivo](evento));
}

/**
 * Filtro opcional del catálogo. Sin `universidad` → sin filtro. Un valor que no es exactamente
 * ESPOL, UG o UCSG, o más de un valor, → 400 `VALIDACION` con el campo `universidad`.
 */
function filtroUniversidad(valores: string[] | undefined): Universidad | undefined {
  if (valores === undefined || valores.length === 0) return undefined;
  const [valor] = valores;
  if (valores.length === 1 && esUniversidad(valor)) return valor;
  throw errorDeValidacion([{ campo: 'universidad', mensaje: `Elige una universidad válida: ${UNIVERSIDADES.join(', ')}.` }]);
}

const noEncontrado = () => new ErrorPasate('NO_ENCONTRADO', 404, 'El evento no existe.');

const conflictoTemporal = () =>
  new ErrorPasate('CONFLICTO_TEMPORAL', 503, 'Hay mucha demanda en este evento. Intenta de nuevo en unos segundos.');

/**
 * Estado_Elegibilidad de la Sesion para un evento, con la misma función del Modulo_Reglas que
 * decide la reserva (Req. 7.6). `cupos` son los contadores guardados del propio evento.
 */
function elegibilidadDe(cuenta: RegistroCuenta, e: EventoConCupos, yaReservado: boolean, ahora: Date): ElegibilidadJson {
  return elegibilidadJson(evaluarElegibilidad(cuenta, e, e, yaReservado, ahora), cuenta, e);
}

/** Solo un Estudiante puede tener Reservas; a un Organizador no se le consulta. */
async function tieneReserva(repo: Repositorio, cuenta: RegistroCuenta, eventoId: string): Promise<boolean> {
  if (cuenta.rol !== 'ESTUDIANTE') return false;
  return (await repo.obtenerReserva(eventoId, cuenta.sub)) !== null;
}

/**
 * Resolutor de clubes con caché por solicitud: cada `clubId` se lee una sola vez del repositorio,
 * aunque varios eventos lo compartan o se pida en paralelo (se guarda la promesa, no el valor).
 */
export function crearResolutorClubes(repo: Repositorio) {
  const cache = new Map<string, Promise<Club | null>>();
  return (id: string): Promise<Club | null> => {
    let club = cache.get(id);
    if (!club) {
      club = repo.obtenerClub(id);
      cache.set(id, club);
    }
    return club;
  };
}

export function rutasEventos(app: Hono<Entorno>, deps: Dependencias): void {
  const esperarReintento = deps.esperarReintento ?? esperarReintentoAleatorio;

  // Catálogo con la elegibilidad de la Sesion en cada evento (Req. 7.3, 7.6): solo eventos cuyo
  // fin es posterior al reloj de la app, ordenados por inicio (Req. 7.2). `?universidad=` filtra
  // por Universidad_Anfitriona (Req. 7.4); es solo de presentación y no entra en ninguna decisión
  // de autorización ni de elegibilidad. El Enlace_Acceso solo va en los eventos que la Sesion
  // reservó o que son de su club (Req. 7.10).
  app.get('/eventos', async (c) => {
    const cuenta = c.var.cuenta;
    const universidad = filtroUniversidad(c.req.queries('universidad'));
    const [todos, reservados] = await Promise.all([
      deps.repo.listarEventos(),
      cuenta.rol === 'ESTUDIANTE' ? deps.repo.listarIdsEventosReservados(cuenta.sub) : Promise.resolve([]),
    ]);
    const eventos = filtrarCatalogo(todos, c.var.ahora, universidad);
    const conReserva = new Set(reservados);
    const club = crearResolutorClubes(deps.repo);
    const clubes = await Promise.all(eventos.map((e) => club(e.clubId)));
    return c.json({
      eventos: eventos.map((e, i) => {
        const reservado = conReserva.has(e.id);
        return eventoJson(e, {
          conEnlace: puedeVerEnlace(cuenta, e, reservado),
          club: clubes[i] ?? null,
          elegibilidad: elegibilidadDe(cuenta, e, reservado, c.var.ahora),
        });
      }),
    });
  });

  // Ficha_Evento con la elegibilidad de la Sesion (Req. 7.5, 7.6) y el Enlace_Acceso solo para
  // quien tiene Reserva o es Organizador_Anfitrion (Req. 7.10).
  app.get('/eventos/:id', async (c) => {
    const cuenta = c.var.cuenta;
    const evento = await deps.repo.obtenerEvento(c.req.param('id'));
    if (!evento) throw noEncontrado();
    const [club, yaReservado] = await Promise.all([
      deps.repo.obtenerClub(evento.clubId),
      tieneReserva(deps.repo, cuenta, evento.id),
    ]);
    return c.json({
      evento: eventoJson(evento, {
        conEnlace: puedeVerEnlace(cuenta, evento, yaReservado),
        club,
        elegibilidad: elegibilidadDe(cuenta, evento, yaReservado, c.var.ahora),
      }),
    });
  });

  // Publicación (Req. 6.1, 6.2, 6.17): club y universidad del Registro_Cuenta; las claves
  // desconocidas del cuerpo (clubId, universidadAnfitriona…) se descartan en el esquema.
  app.post('/eventos', async (c) => {
    const cuenta = exigirRol(c, 'ORGANIZADOR', 'Solo los organizadores pueden publicar eventos.');
    const club = cuenta.clubId ? await deps.repo.obtenerClub(cuenta.clubId) : null;
    if (!club) throw new ErrorPasate('PROHIBIDO', 403, 'Tu cuenta no está vinculada a un club.');

    const r = validarEventoNuevo(await leerJson(c), club.universidad, c.var.ahora);
    if (!r.ok) throw errorDeValidacion(r.campos);

    const evento: Evento = { id: randomUUID(), ...r.datos, clubId: club.id, universidadAnfitriona: club.universidad, esDemo: false };
    await deps.repo.crearEvento(evento);
    const creado: EventoConCupos = { ...evento, reservasInternas: 0, reservasExternas: 0 };
    return c.json(
      {
        evento: eventoJson(creado, {
          conEnlace: puedeVerEnlace(cuenta, creado, false),
          club,
          elegibilidad: elegibilidadDe(cuenta, creado, false, c.var.ahora),
        }),
      },
      201,
    );
  });

  // Reserva (Req. 8, 9). Flujo:
  //   1. 404 si el evento no existe (Req. 8.11).
  //   2. Evaluar con `evaluarElegibilidad` y la reserva propia: un motivo → Respuesta_Error con
  //      `codigo` = motivo y el estado de ESTADO_HTTP_MOTIVO (Req. 8.2–8.10, 20.3).
  //   3. Transacción condicional (Req. 9.1). Si se cancela:
  //      - DUPLICADA → 409 YA_RESERVADO.
  //      - CONDICION_EVENTO → releer evento y reserva y reevaluar con el mismo `ahora`.
  //      - CONFLICTO → espera aleatoria y reintento.
  //      1 transacción inicial + hasta MAX_REINTENTOS_RESERVA reintentos (por CONFLICTO o por una
  //      CONDICION_EVENTO cuya reevaluación aún permite reservar); luego 503 CONFLICTO_TEMPORAL.
  // Ningún rechazo crea Reserva ni modifica cupos: solo la transacción escribe (Req. 9.5).
  app.post('/eventos/:id/reservas', async (c) => {
    const cuenta = c.var.cuenta;
    const ahora = c.var.ahora;
    const id = c.req.param('id');
    let evento = await deps.repo.obtenerEvento(id);
    if (!evento) throw noEncontrado();

    for (let reintentos = 0; ; reintentos += 1) {
      const yaReservado = await tieneReserva(deps.repo, cuenta, evento.id);
      const eleg = evaluarElegibilidad(cuenta, evento, evento, yaReservado, ahora);
      if (eleg.estado === 'YA_RESERVADO') throw errorMotivo('YA_RESERVADO', evento);
      if (eleg.estado === 'NO_PUEDE_RESERVAR') throw errorMotivo(eleg.motivo, evento);
      if (reintentos > MAX_REINTENTOS_RESERVA) throw conflictoTemporal();

      const r = await deps.repo.reservar(evento, cuenta, eleg.tipo, ahora);
      if (r.ok) return reservaCreada(c, evento, r.reserva);
      if (r.causa === 'DUPLICADA') throw errorMotivo('YA_RESERVADO', evento);
      // Esperar solo si queda un reintento por hacer.
      if (r.causa === 'CONFLICTO' && reintentos < MAX_REINTENTOS_RESERVA) await esperarReintento();

      // Releer el evento (lectura consistente) para reevaluar con los contadores actuales.
      const actual = await deps.repo.obtenerEvento(id);
      if (!actual) throw noEncontrado();
      evento = actual;
    }
  });
}

/** 201 de una reserva creada: Sede, Instrucciones_Visitantes y, si aplica, Enlace_Acceso (Req. 8.12). */
function reservaCreada(c: Context<Entorno>, evento: EventoConCupos, reserva: Reserva) {
  const enlace = enlaceParaReserva(evento);
  return c.json(
    {
      reserva: {
        eventoId: reserva.eventoId,
        tipo: reserva.tipo,
        creadaEn: reserva.creadaEn.toISOString(),
      },
      evento: {
        id: evento.id,
        titulo: evento.titulo,
        inicio: evento.inicio.toISOString(),
        fin: evento.fin.toISOString(),
        modalidad: evento.modalidad,
        universidadAnfitriona: evento.universidadAnfitriona,
      },
      ...(evento.sede ? { sede: { campus: evento.sede.campus, lugar: evento.sede.lugar } } : {}),
      instrucciones: evento.instrucciones,
      ...(enlace !== undefined ? { enlaceAcceso: enlace } : {}),
    },
    201,
  );
}
