// Rutas de eventos: catálogo, ficha, publicación y reserva.
// Universidad, Rol y Club salen siempre de `c.var.cuenta` (Registro_Cuenta), nunca de la solicitud.
import { randomUUID } from 'node:crypto';
import type { Hono } from 'hono';
import {
  errorDeValidacion,
  ErrorPasate,
  validarEventoNuevo,
  type Club,
  type Evento,
  type Motivo,
  type RegistroCuenta,
  type TipoReserva,
  type Universidad,
} from '@pasate/core';
import type { Dependencias, Entorno } from '../contexto';
import { leerJson } from '../http';
import { eventoJson } from '../presentacion';
import type { EventoConCupos, Repositorio } from '../repositorio/tipos';

/** Clasificación de la Reserva (Req. 8.1). La tarea 3.1 la traslada a `@pasate/core` (`clasificar`). */
function clasificarReserva(universidadEstudiante: Universidad, anfitriona: Universidad): TipoReserva {
  return universidadEstudiante === anfitriona ? 'INTERNA' : 'EXTERNA';
}

/** Textos provisionales de los motivos; la tarea 3.1 los reemplaza por `TEXTO_MOTIVO` del core. */
const MENSAJE_MOTIVO: Readonly<Partial<Record<Motivo, string>>> = {
  NO_ES_ESTUDIANTE: 'Solo los estudiantes pueden reservar.',
  EVENTO_INICIADO: 'El evento ya comenzó; no admite reservas.',
  YA_RESERVADO: 'Ya tienes una reserva en este evento.',
  CUPOS_INTERNOS_AGOTADOS: 'No quedan cupos para estudiantes de la universidad anfitriona.',
  CUPOS_EXTERNOS_AGOTADOS: 'No quedan cupos para estudiantes de otras universidades.',
};

function errorMotivo(motivo: Motivo): ErrorPasate {
  const estado = motivo === 'NO_ES_ESTUDIANTE' ? 403 : 409;
  return new ErrorPasate(motivo, estado, MENSAJE_MOTIVO[motivo] ?? 'No puedes reservar en este evento.');
}

const noEncontrado = () => new ErrorPasate('NO_ENCONTRADO', 404, 'El evento no existe.');

/** El Organizador_Anfitrion ve el Enlace_Acceso. La regla completa (con Reserva) es la tarea 3.9. */
const esOrganizadorAnfitrion = (c: RegistroCuenta, e: Evento) => c.rol === 'ORGANIZADOR' && c.clubId === e.clubId;

/**
 * Resolutor de clubes con caché por solicitud: cada `clubId` se lee una sola vez del repositorio,
 * aunque varios eventos lo compartan o se pida en paralelo (se guarda la promesa, no el valor).
 */
function crearResolutorClubes(repo: Repositorio) {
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
  app.get('/eventos', async (c) => {
    const eventos = await deps.repo.listarEventos();
    const club = crearResolutorClubes(deps.repo);
    const clubes = await Promise.all(eventos.map((e) => club(e.clubId)));
    return c.json({ eventos: eventos.map((e, i) => eventoJson(e, { conEnlace: false, club: clubes[i] ?? null })) });
  });

  app.get('/eventos/:id', async (c) => {
    const evento = await deps.repo.obtenerEvento(c.req.param('id'));
    if (!evento) throw noEncontrado();
    const club = await deps.repo.obtenerClub(evento.clubId);
    return c.json({ evento: eventoJson(evento, { conEnlace: esOrganizadorAnfitrion(c.var.cuenta, evento), club }) });
  });

  // Publicación (Req. 6.1, 6.2, 6.17): club y universidad del Registro_Cuenta; las claves
  // desconocidas del cuerpo (clubId, universidadAnfitriona…) se descartan en el esquema.
  app.post('/eventos', async (c) => {
    const cuenta = c.var.cuenta;
    if (cuenta.rol !== 'ORGANIZADOR') {
      throw new ErrorPasate('PROHIBIDO', 403, 'Solo los organizadores pueden publicar eventos.');
    }
    const club = cuenta.clubId ? await deps.repo.obtenerClub(cuenta.clubId) : null;
    if (!club) throw new ErrorPasate('PROHIBIDO', 403, 'Tu cuenta no está vinculada a un club.');

    const r = validarEventoNuevo(await leerJson(c), club.universidad, c.var.ahora);
    if (!r.ok) throw errorDeValidacion(r.campos);

    const evento: Evento = { id: randomUUID(), ...r.datos, clubId: club.id, universidadAnfitriona: club.universidad, esDemo: false };
    await deps.repo.crearEvento(evento);
    const creado: EventoConCupos = { ...evento, reservasInternas: 0, reservasExternas: 0 };
    return c.json({ evento: eventoJson(creado, { conEnlace: true, club }) }, 201);
  });

  // Reserva (Req. 8.1, 8.12): clasificación interna o externa y transacción condicional.
  // Los motivos de política (Solo_Propia, invitadas) y los reintentos llegan en la tarea 3.4.
  app.post('/eventos/:id/reservas', async (c) => {
    const cuenta = c.var.cuenta;
    const ahora = c.var.ahora;
    const evento = await deps.repo.obtenerEvento(c.req.param('id'));
    if (!evento) throw noEncontrado();
    if (cuenta.rol !== 'ESTUDIANTE') throw errorMotivo('NO_ES_ESTUDIANTE');
    if (evento.inicio.getTime() <= ahora.getTime()) throw errorMotivo('EVENTO_INICIADO');

    const tipo = clasificarReserva(cuenta.universidad, evento.universidadAnfitriona);
    const r = await deps.repo.reservar(evento, cuenta, tipo, ahora);
    if (!r.ok) {
      if (r.causa === 'DUPLICADA') throw errorMotivo('YA_RESERVADO');
      if (r.causa === 'CONFLICTO') {
        throw new ErrorPasate('CONFLICTO_TEMPORAL', 503, 'Hay mucha demanda en este evento. Intenta de nuevo.');
      }
      // CONDICION_EVENTO: releer para distinguir evento eliminado, iniciado o bolsa llena.
      const actual = await deps.repo.obtenerEvento(evento.id);
      if (!actual) throw noEncontrado();
      if (actual.inicio.getTime() <= ahora.getTime()) throw errorMotivo('EVENTO_INICIADO');
      throw errorMotivo(tipo === 'INTERNA' ? 'CUPOS_INTERNOS_AGOTADOS' : 'CUPOS_EXTERNOS_AGOTADOS');
    }

    const conEnlace = evento.modalidad !== 'PRESENCIAL' && evento.enlaceAcceso !== undefined;
    return c.json(
      {
        reserva: {
          eventoId: r.reserva.eventoId,
          tipo: r.reserva.tipo,
          creadaEn: r.reserva.creadaEn.toISOString(),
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
        ...(conEnlace ? { enlaceAcceso: evento.enlaceAcceso } : {}),
      },
      201,
    );
  });
}
