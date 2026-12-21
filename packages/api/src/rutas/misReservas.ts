// Mis_Reservas (Req. 10.1, 10.2): las Reservas de la Cuenta de la Sesion con los datos para llegar.
// El `sub` sale solo del Registro_Cuenta cargado a partir del token, nunca de la solicitud (Req. 1.6).
import type { Hono } from 'hono';
import { exigirRol } from '../autorizacion';
import type { Dependencias, Entorno } from '../contexto';
import { miReservaJson } from '../presentacion';
import { crearResolutorClubes } from './eventos';

export function rutasMisReservas(app: Hono<Entorno>, deps: Dependencias): void {
  // Query GSI2 `USER#sub` + BatchGetItem de los eventos. Si el evento de una Reserva ya no existe,
  // la Reserva se omite. Orden por inicio ascendente (y por id del evento si empatan).
  app.get('/yo/reservas', async (c) => {
    const cuenta = exigirRol(c, 'ESTUDIANTE', 'Mis reservas es solo para estudiantes.');
    const reservas = await deps.repo.listarReservasDeEstudiante(cuenta.sub);
    const eventos = new Map((await deps.repo.obtenerEventos(reservas.map((r) => r.eventoId))).map((e) => [e.id, e]));
    const club = crearResolutorClubes(deps.repo);

    const conEvento = reservas
      .filter((r) => r.sub === cuenta.sub)
      .flatMap((r) => {
        const e = eventos.get(r.eventoId);
        return e ? [{ r, e }] : [];
      })
      .sort((a, b) => a.e.inicio.getTime() - b.e.inicio.getTime() || a.e.id.localeCompare(b.e.id));
    const clubes = await Promise.all(conEvento.map(({ e }) => club(e.clubId)));

    return c.json({ reservas: conEvento.map(({ r, e }, i) => miReservaJson(r, e, clubes[i] ?? null)) });
  });
}
