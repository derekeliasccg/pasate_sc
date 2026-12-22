// Rutas del Organizador: Mis eventos con conteos, reservas de un evento y marca de Asistencia
// (Req. 11, 12). El Rol y el Club salen solo del Registro_Cuenta de la Sesion (`c.var.cuenta`),
// nunca del cuerpo, la consulta ni las cabeceras (Req. 1.5, 1.6).
import type { Context, Hono } from 'hono';
import {
  calcularConteosEvento,
  ErrorPasate,
  particionarPorMomento,
  proyectarEstudianteParaOrganizador,
  sumarConteos,
  type Reserva,
} from '@pasate/core';
import { exigirRol } from '../autorizacion';
import type { Dependencias, Entorno } from '../contexto';
import { eventoClubJson } from '../presentacion';
import type { EventoConCupos } from '../repositorio/tipos';

const MENSAJE_SOLO_ORGANIZADOR = 'Esta sección es solo para organizadores de clubes.';

/** Club de la Sesion: 403 `PROHIBIDO` a estudiantes (Req. 11.4) y a organizadores sin club. */
function clubDeSesion(c: Context<Entorno>): string {
  const cuenta = exigirRol(c, 'ORGANIZADOR', MENSAJE_SOLO_ORGANIZADOR);
  if (!cuenta.clubId) throw new ErrorPasate('PROHIBIDO', 403, 'Tu cuenta no está vinculada a un club.');
  return cuenta.clubId;
}

const eventoNoEncontrado = () => new ErrorPasate('NO_ENCONTRADO', 404, 'El evento no existe.');

/**
 * Evento del Club_Anfitrion de la Sesion: 404 si no existe; 403 `PROHIBIDO` si es de otro club,
 * antes de leer o modificar sus reservas (Req. 11.3).
 */
async function eventoDelClub(c: Context<Entorno>, deps: Dependencias): Promise<EventoConCupos> {
  const clubId = clubDeSesion(c);
  const evento = await deps.repo.obtenerEvento(c.req.param('id') ?? '');
  if (!evento) throw eventoNoEncontrado();
  if (evento.clubId !== clubId) {
    throw new ErrorPasate('PROHIBIDO', 403, 'Solo los organizadores del club anfitrión pueden gestionar este evento.');
  }
  return evento;
}

const compararTexto = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

export function rutasClub(app: Hono<Entorno>, deps: Dependencias): void {
  // Mis eventos (Req. 11.1, 12.8): todos los eventos del club, también los terminados, separados en
  // próximos (`fin > ahora`) y pasados con `particionarPorMomento`. Cada evento lleva sus conteos,
  // calculados desde las Reservas guardadas (Req. 12.5), y `resumen` es su suma campo a campo.
  app.get('/club/eventos', async (c) => {
    const clubId = clubDeSesion(c);
    const eventos = (await deps.repo.listarEventosDeClub(clubId)).filter((e) => e.clubId === clubId);
    const reservas = await Promise.all(eventos.map((e) => deps.repo.listarReservasDeEvento(e.id)));
    const conConteos = eventos.map((e, i) => ({ ...e, conteos: calcularConteosEvento(e, reservas[i] ?? []) }));
    const { proximos, pasados } = particionarPorMomento(conConteos, c.var.ahora);
    // `disponibles` sale de los mismos conteos (no de los contadores de GSI2, que pueden ir atrasados).
    const json = (e: (typeof conConteos)[number]) => ({ ...eventoClubJson(e, e.conteos), conteos: e.conteos });
    return c.json({
      proximos: proximos.map(json),
      pasados: pasados.map(json),
      resumen: sumarConteos(conConteos.map((e) => e.conteos)),
    });
  });

  // Reservas de un evento del club (Req. 11.2, 3.9) con sus conteos (Req. 12.1–12.7). De cada
  // estudiante solo van nombre, apellido, Universidad y carrera (`proyectarEstudianteParaOrganizador`);
  // nunca el correo. `reservaId` es el `sub` del estudiante: un identificador opaco que el
  // organizador solo usa para marcar la Asistencia de esa Reserva y que no da acceso a la cuenta.
  // Si el Registro_Cuenta ya no existe, `estudiante` es `null`. Orden por `creadaEn` y `reservaId`.
  app.get('/club/eventos/:id/reservas', async (c) => {
    const evento = await eventoDelClub(c, deps);
    const reservas = (await deps.repo.listarReservasDeEvento(evento.id)).filter((r) => r.eventoId === evento.id);
    const cuentas = new Map((await deps.repo.obtenerCuentas(reservas.map((r) => r.sub))).map((cu) => [cu.sub, cu]));
    const ordenadas = [...reservas].sort(
      (a, b) => a.creadaEn.getTime() - b.creadaEn.getTime() || compararTexto(a.sub, b.sub),
    );
    // Conteos y cupos libres salen del mismo conjunto de Reservas leído arriba.
    const conteos = calcularConteosEvento(evento, reservas);
    return c.json({
      evento: eventoClubJson(evento, conteos),
      conteos,
      reservas: ordenadas.map((r: Reserva) => {
        const cuenta = cuentas.get(r.sub);
        return {
          reservaId: r.sub,
          estudiante: cuenta ? proyectarEstudianteParaOrganizador(cuenta) : null,
          tipo: r.tipo,
          creadaEn: r.creadaEn.toISOString(),
          asistencia: r.asistenciaEn ? r.asistenciaEn.toISOString() : null,
        };
      }),
    });
  });

  // Marca de Asistencia (Req. 11.5–11.8), sin cuerpo. La primera marca guarda el momento de la
  // solicitud; las siguientes responden 200 `cambiado: false` con la marca existente, sin cambiarla
  // (idempotente). Una Reserva que no existe en este evento, aunque exista en otro, → 404.
  app.put('/club/eventos/:id/reservas/:reservaId/asistencia', async (c) => {
    const evento = await eventoDelClub(c, deps);
    const r = await deps.repo.marcarAsistencia(evento.id, c.req.param('reservaId') ?? '', c.var.ahora);
    if (r.estado === 'NO_EXISTE') throw new ErrorPasate('NO_ENCONTRADO', 404, 'La reserva no existe en este evento.');
    return c.json({ cambiado: r.estado === 'MARCADA', asistencia: r.asistenciaEn.toISOString() });
  });
}
