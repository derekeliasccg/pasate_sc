// App Hono de la Pasate_API. La misma app corre en AWS Lambda y en el servidor Node local;
// solo cambian las dependencias (repositorio, identidad, reloj, log y origen web).
//
// Middleware, en orden:
//   idSolicitud → log JSON → errores (onError con aRespuestaError) → CORS (solo si `corsEnApp`) →
//   origen de la web en métodos que modifican datos (403 ORIGEN_NO_PERMITIDO) → autenticación (401 NO_AUTENTICADO) → carga del Registro_Cuenta (403 CUENTA_SIN_REGISTRO) → ruta.
// Las rutas públicas (`/salud` y `/local/auth/*`) se saltan la autenticación.
import { randomUUID } from 'node:crypto';
import { Hono, type Context } from 'hono';
import { cors } from 'hono/cors';
import { matchedRoutes } from 'hono/route';
import type { ContentfulStatusCode } from 'hono/utils/http-status';
import { aRespuestaError, ErrorPasate } from '@pasate/core';
import { exigirOrigenWeb } from './autorizacion';
import type { Dependencias, Entorno } from './contexto';
import { hashSub, RUTA_NO_ENCONTRADA } from './log';
import { cuentaJson } from './presentacion';
import { rutasClub } from './rutas/club';
import { rutasEventos } from './rutas/eventos';
import { rutasMisReservas } from './rutas/misReservas';
import { rutasPerfil } from './rutas/perfil';

export type { Dependencias } from './contexto';

export const CABECERA_ID_SOLICITUD = 'x-id-solicitud';
const PREFIJO_IDENTIDAD_LOCAL = '/local/auth';

/**
 * Plantilla de la ruta que atiende la solicitud (p. ej. `/eventos/:id`), para los logs
 * (Req. 16.10). Se toma del último handler coincidente con método concreto; los middleware
 * (`app.use`, método `ALL`) no cuentan. Funciona también si la solicitud falla antes de
 * llegar al handler (p. ej. 401). Sin handler, devuelve la etiqueta fija `NO_ENCONTRADA`.
 */
function plantillaDeRuta(c: Context): string {
  const handler = matchedRoutes(c).findLast((r) => r.method !== 'ALL');
  return handler?.path ?? RUTA_NO_ENCONTRADA;
}

export function createApp(deps: Dependencias): Hono<Entorno> {
  const app = new Hono<Entorno>();
  const esRutaPublica = (ruta: string) =>
    ruta === '/salud' || (deps.rutasIdentidadLocal !== undefined && ruta.startsWith(`${PREFIJO_IDENTIDAD_LOCAL}/`));

  // 1. idSolicitud: un UUID por solicitud, también en la cabecera de respuesta (Req. 20.5).
  app.use('*', async (c, next) => {
    const idSolicitud = randomUUID();
    c.set('idSolicitud', idSolicitud);
    c.set('ahora', deps.reloj());
    await next();
    c.header(CABECERA_ID_SOLICITUD, idSolicitud);
  });

  // 2. Log JSON de cada solicitud, sin datos personales (Req. 16.10, 20.5).
  app.use('*', async (c, next) => {
    const inicio = performance.now();
    await next();
    const estado = c.res.status;
    const codigo = c.get('codigo');
    const subHash = c.get('subHash');
    deps.log({
      nivel: estado >= 500 ? 'error' : estado >= 400 ? 'warn' : 'info',
      evento: 'solicitud',
      idSolicitud: c.var.idSolicitud,
      metodo: c.req.method,
      ruta: plantillaDeRuta(c),
      estado,
      duracionMs: Math.round(performance.now() - inicio),
      ...(codigo ? { codigo } : {}),
      ...(subHash ? { subHash } : {}),
    });
  });

  // 3. Errores: toda respuesta 4xx/5xx es una Respuesta_Error (Req. 20.1, 20.4).
  app.onError((error, c) => {
    const idSolicitud = c.get('idSolicitud') ?? randomUUID();
    const { estado, cuerpo } = aRespuestaError(error, idSolicitud);
    c.set('codigo', cuerpo.codigo);
    if (!(error instanceof ErrorPasate)) {
      deps.log({ nivel: 'error', evento: 'excepcion', idSolicitud, tipoError: error.name || 'Error' });
    }
    return c.json(cuerpo, estado as ContentfulStatusCode);
  });

  app.notFound((c) => {
    c.set('codigo', 'NO_ENCONTRADO');
    return c.json({ codigo: 'NO_ENCONTRADO', mensaje: 'Recurso no encontrado.', idSolicitud: c.var.idSolicitud }, 404);
  });

  // 4. CORS: solo el origen configurado de la Pasate_Web (Req. 1.13). Un origen ajeno no recibe
  // `Access-Control-Allow-Origin`. Sin credenciales: la sesión viaja en `Authorization: Bearer`.
  // PUT es para las rutas de perfil y asistencia del contrato de la API.
  // En Lambda (`corsEnApp: false`) las cabeceras CORS las pone solo API Gateway.
  if (deps.corsEnApp ?? true) {
    app.use(
      '*',
      cors({
        origin: (origen) => (origen === deps.origenWeb ? origen : null),
        allowMethods: ['GET', 'POST', 'PUT'],
        allowHeaders: ['Authorization', 'Content-Type'],
        exposeHeaders: [CABECERA_ID_SOLICITUD],
        credentials: false,
        maxAge: 600,
      }),
    );
  }

  // 4b. Una solicitud que modifica datos con un `Origin` ajeno no se procesa (403 ORIGEN_NO_PERMITIDO).
  app.use('*', exigirOrigenWeb(deps.origenWeb));

  // 5 y 6. Autenticación y carga del Registro_Cuenta. El `sub` sale solo del token.
  app.use('*', async (c, next) => {
    if (esRutaPublica(c.req.path)) return next();
    const sub = await deps.identidad(c);
    if (!sub) throw new ErrorPasate('NO_AUTENTICADO', 401, 'Inicia sesión para continuar.');
    c.set('subHash', hashSub(sub));
    const cuenta = await deps.repo.obtenerCuenta(sub);
    if (!cuenta) {
      throw new ErrorPasate('CUENTA_SIN_REGISTRO', 403, 'Tu cuenta no tiene un registro en Pásate. Contacta al equipo de la demo.');
    }
    c.set('cuenta', cuenta);
    return next();
  });

  // Rutas públicas.
  app.get('/salud', (c) => c.json({ estado: 'ok' }));
  if (deps.rutasIdentidadLocal) app.route(PREFIJO_IDENTIDAD_LOCAL, deps.rutasIdentidadLocal);

  // Rutas protegidas.
  app.get('/yo', (c) => c.json(cuentaJson(c.var.cuenta)));
  rutasPerfil(app, deps);
  rutasEventos(app, deps);
  rutasMisReservas(app, deps);
  rutasClub(app, deps);

  return app;
}
