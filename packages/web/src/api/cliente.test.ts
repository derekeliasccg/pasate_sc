import { describe, expect, it, vi } from 'vitest';
import { crearAuthEnMemoria, crearFetchFalso, respuestaJson } from '../prueba/apoyo';
import { ErrorSesionTemporal } from '../auth/tipos';
import { crearClienteApi } from './cliente';
import { MENSAJE_SIN_CONEXION } from './http';

describe('Cliente HTTP de la API', () => {
  it('R1.4 envía el Token_Acceso como Bearer y devuelve los datos en { ok: true }', async () => {
    const fetch = crearFetchFalso({ 'GET /api/eventos': () => respuestaJson(200, { eventos: [] }) });
    const api = crearClienteApi({ baseUrl: '/api', auth: crearAuthEnMemoria('tok-1'), fetch });

    const r = await api.listarEventos();

    expect(r).toEqual({ ok: true, datos: { eventos: [] } });
    const cabeceras = fetch.llamadas[0]?.init?.headers as Record<string, string>;
    expect(cabeceras.Authorization).toBe('Bearer tok-1');
  });

  it('R20.2 interpreta la Respuesta_Error de validación con sus campos', async () => {
    const cuerpo = {
      codigo: 'VALIDACION',
      mensaje: 'Revisa los campos marcados.',
      idSolicitud: 'id-400',
      campos: [{ campo: 'titulo', mensaje: 'El título debe tener al menos 3 caracteres.' }],
    };
    const fetch = crearFetchFalso({ 'POST /api/eventos': () => respuestaJson(400, cuerpo) });
    const api = crearClienteApi({ baseUrl: '/api', auth: crearAuthEnMemoria('tok-1'), fetch });

    const r = await api.publicarEvento({ titulo: 'x' });

    expect(r).toEqual({ ok: false, error: { ...cuerpo, estado: 400 } });
    const cabeceras = fetch.llamadas[0]?.init?.headers as Record<string, string>;
    expect(cabeceras['Content-Type']).toBe('application/json');
  });

  it('R20.3 un rechazo de reserva conserva el Motivo_Restriccion como código', async () => {
    const cuerpo = { codigo: 'CUPOS_EXTERNOS_AGOTADOS', mensaje: 'No quedan cupos.', idSolicitud: 'id-409' };
    const fetch = crearFetchFalso({ 'POST /api/eventos/evt%2F1/reservas': () => respuestaJson(409, cuerpo) });
    const api = crearClienteApi({ baseUrl: '/api', auth: crearAuthEnMemoria('tok-1'), fetch });

    const r = await api.reservar('evt/1');

    expect(r).toEqual({ ok: false, error: { ...cuerpo, estado: 409 } });
  });

  it('R20.1 un cuerpo que no es Respuesta_Error se normaliza con un código estable', async () => {
    const fetch = crearFetchFalso({
      'GET /api/eventos': () => new Response('<html>Bad gateway</html>', { status: 502, headers: { 'x-id-solicitud': 'id-502' } }),
    });
    const api = crearClienteApi({ baseUrl: '/api', auth: crearAuthEnMemoria('tok-1'), fetch });

    const r = await api.listarEventos();

    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.error.codigo).toBe('ERROR_INESPERADO');
      expect(r.error.estado).toBe(502);
      expect(r.error.idSolicitud).toBe('id-502');
      expect(r.error.mensaje).not.toContain('html');
    }
  });

  it('R14.5 un fallo de red se devuelve como SIN_CONEXION sin lanzar', async () => {
    const api = crearClienteApi({
      baseUrl: '/api',
      auth: crearAuthEnMemoria('tok-1'),
      fetch: async () => {
        throw new TypeError('Failed to fetch');
      },
    });

    const r = await api.obtenerYo();

    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toMatchObject({ codigo: 'SIN_CONEXION', estado: 0 });
  });

  it('R14.5 si el token no se pudo leer por un fallo temporal, no envía la solicitud ni cierra la sesión; el reintento va con el token', async () => {
    const fetch = crearFetchFalso({ 'GET /api/eventos': () => respuestaJson(200, { eventos: [] }) });
    const obtenerTokenAcceso = vi
      .fn<() => Promise<string | null>>()
      .mockRejectedValueOnce(new ErrorSesionTemporal({ cause: new TypeError('Failed to fetch') }))
      .mockResolvedValueOnce('tok-1');
    const api = crearClienteApi({ baseUrl: '/api', auth: { obtenerTokenAcceso }, fetch });
    const oyente = vi.fn();
    api.alNoAutenticado(oyente);

    const r = await api.listarEventos();

    expect(r).toEqual({ ok: false, error: { codigo: 'SIN_CONEXION', mensaje: MENSAJE_SIN_CONEXION, idSolicitud: '', estado: 0 } });
    expect(fetch.llamadas).toHaveLength(0);
    expect(oyente).not.toHaveBeenCalled();

    expect(await api.listarEventos()).toEqual({ ok: true, datos: { eventos: [] } });
    expect((fetch.llamadas[0]?.init?.headers as Record<string, string>).Authorization).toBe('Bearer tok-1');
  });

  it('R1.11 un 401 avisa a los suscriptores para cerrar la sesión', async () => {
    const fetch = crearFetchFalso({ 'GET /api/yo': () => respuestaJson(401, { message: 'Unauthorized' }) });
    const api = crearClienteApi({ baseUrl: '/api', auth: crearAuthEnMemoria('tok-vencido'), fetch });
    const oyente = vi.fn();
    const anular = api.alNoAutenticado(oyente);

    const r = await api.obtenerYo();
    anular();
    await api.obtenerYo();

    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error.codigo).toBe('NO_AUTENTICADO');
    expect(oyente).toHaveBeenCalledTimes(1);
  });
});
