import { afterEach, describe, expect, it, vi } from 'vitest';
import { crearFetchFalso, respuestaJson } from '../prueba/apoyo';
import { guardarTokenEnCookie, leerTokenDeCookie, NOMBRE_COOKIE_TOKEN } from './cookies';
import { crearClienteAuthLocal } from './local';

/** `document` mínimo que registra cada asignación de `cookie`. */
function documentoQueRegistra() {
  const escrituras: string[] = [];
  return {
    escrituras,
    get cookie() {
      return '';
    },
    set cookie(valor: string) {
      escrituras.push(valor);
    },
  };
}

describe('ClienteAuth local', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('R1.3 guarda el token en una cookie Secure, SameSite=Strict, Path=/ y de 60 minutos', () => {
    const doc = documentoQueRegistra();
    guardarTokenEnCookie('abc.def.ghi', doc);
    expect(doc.escrituras).toHaveLength(1);
    const partes = (doc.escrituras[0] ?? '').split(';').map((p) => p.trim());
    expect(partes[0]).toBe(`${NOMBRE_COOKIE_TOKEN}=abc.def.ghi`);
    expect(partes).toContain('Secure');
    expect(partes).toContain('SameSite=Strict');
    expect(partes).toContain('Path=/');
    expect(partes).toContain('Max-Age=3600');
  });

  it('R1.3 al iniciar sesión el token queda en la cookie y nada en localStorage ni sessionStorage', async () => {
    const setItem = vi.spyOn(Storage.prototype, 'setItem');
    const fetch = crearFetchFalso({
      'POST /api/local/auth/login': () => respuestaJson(200, { token: 'tok-123', expiraEn: '2030-01-01T00:00:00.000Z' }),
    });
    const auth = crearClienteAuthLocal({ baseUrl: '/api', fetch });

    const r = await auth.iniciarSesion('est1@ug.demo.test', 'clave-de-prueba-1');

    expect(r.ok).toBe(true);
    expect(await auth.obtenerTokenAcceso()).toBe('tok-123');
    expect(leerTokenDeCookie()).toBe('tok-123');
    expect(setItem).not.toHaveBeenCalled();
    expect(localStorage.length).toBe(0);
    expect(sessionStorage.length).toBe(0);
    expect(JSON.parse(String(fetch.llamadas[0]?.init?.body))).toEqual({ correo: 'est1@ug.demo.test', contrasena: 'clave-de-prueba-1' });
  });

  it('R1.2 credenciales inválidas devuelven el mensaje genérico de la API y no guardan token', async () => {
    const fetch = crearFetchFalso({
      'POST /api/local/auth/login': () =>
        respuestaJson(401, { codigo: 'CREDENCIALES_INVALIDAS', mensaje: 'Correo o contraseña incorrectos.', idSolicitud: 'id-1' }),
    });
    const auth = crearClienteAuthLocal({ baseUrl: '/api', fetch });

    const r = await auth.iniciarSesion('nadie@ug.demo.test', 'x');

    expect(r).toEqual({
      ok: false,
      error: { codigo: 'CREDENCIALES_INVALIDAS', mensaje: 'Correo o contraseña incorrectos.', idSolicitud: 'id-1', estado: 401 },
    });
    expect(await auth.obtenerTokenAcceso()).toBeNull();
  });

  it('R1.12 cerrar sesión revoca el token en la Identidad_Local y lo borra del navegador', async () => {
    const fetch = crearFetchFalso({ 'POST /api/local/auth/logout': () => respuestaJson(204) });
    const auth = crearClienteAuthLocal({ baseUrl: '/api', fetch });
    guardarTokenEnCookie('tok-456');

    await auth.cerrarSesion();

    const cabeceras = fetch.llamadas[0]?.init?.headers as Record<string, string>;
    expect(cabeceras.Authorization).toBe('Bearer tok-456');
    expect(await auth.obtenerTokenAcceso()).toBeNull();
  });

  it('R2.12 registrar envía el formulario a /local/auth/registro, guarda el token y avisa que el perfil ya quedó guardado', async () => {
    const fetch = crearFetchFalso({
      'POST /api/local/auth/registro': () => respuestaJson(201, { token: 'tok-registro', expiraEn: '2030-01-01T00:00:00.000Z' }),
    });
    const auth = crearClienteAuthLocal({ baseUrl: '/api', fetch });
    const datos = { correo: 'nueva@ug.demo.test', contrasena: 'claveprueba1', nombre: 'Ana', apellido: 'Ficticia', carrera: 'Datos', semestre: 3 };

    expect(await auth.registrar(datos)).toEqual({ ok: true, datos: { perfilIncluido: true } });
    expect(await auth.obtenerTokenAcceso()).toBe('tok-registro');
    expect(JSON.parse(String(fetch.llamadas[0]?.init?.body))).toEqual(datos);
  });

  it('R2.6 un rechazo del registro llega como Respuesta_Error con sus campos y no guarda token', async () => {
    const error = {
      codigo: 'CORREO_EXISTENTE',
      mensaje: 'Este correo ya tiene una cuenta.',
      idSolicitud: 'id-2',
      campos: [{ campo: 'correo', mensaje: 'Este correo ya tiene una cuenta.' }],
    };
    const fetch = crearFetchFalso({ 'POST /api/local/auth/registro': () => respuestaJson(409, error) });
    const auth = crearClienteAuthLocal({ baseUrl: '/api', fetch });

    const r = await auth.registrar({ correo: 'ya@ug.demo.test', contrasena: 'claveprueba1', nombre: 'A', apellido: 'B', carrera: 'Datos', semestre: 1 });

    expect(r).toEqual({ ok: false, error: { ...error, estado: 409 } });
    expect(await auth.obtenerTokenAcceso()).toBeNull();
  });

  it('R1.12 si la red falla al cerrar sesión, el token se borra igual', async () => {
    const auth = crearClienteAuthLocal({
      baseUrl: '/api',
      fetch: async () => {
        throw new TypeError('Failed to fetch');
      },
    });
    guardarTokenEnCookie('tok-789');

    await auth.cerrarSesion();

    expect(await auth.obtenerTokenAcceso()).toBeNull();
  });
});
