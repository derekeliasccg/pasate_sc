// Pruebas de /registro (Req. 2.1, 2.3, 2.6, 2.8, 2.12–2.14) con los dos adaptadores reales de
// identidad: la Identidad_Local sobre un `fetch` simulado y Cognito con Amplify reemplazado por dobles.
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MENSAJE_CORREO_EXISTENTE, MENSAJE_DOMINIO_NO_PERMITIDO, MENSAJE_TOPE_REGISTROS } from '@pasate/core';
import { MENSAJE_SIN_CONEXION } from '../api/http';
import type { CuentaApi } from '../api/tipos';
import { crearClienteCognito } from '../auth/cognito';
import { crearClienteAuthLocal } from '../auth/local';
import type { ClienteAuth } from '../auth/tipos';
import { crearFetchFalso, EVENTO_PUBLICO, renderizarApp, respuestaJson, ubicacionActual } from '../prueba/apoyo';
import { AVISO_DEMO_REGISTRO } from './Registro';

const amplify = vi.hoisted(() => ({
  configure: vi.fn(),
  setKeyValueStorage: vi.fn(),
  signIn: vi.fn(),
  signOut: vi.fn(),
  signUp: vi.fn(),
  autoSignIn: vi.fn(),
  fetchAuthSession: vi.fn(),
}));
vi.mock('aws-amplify', () => ({ Amplify: { configure: amplify.configure } }));
vi.mock('aws-amplify/auth', () => ({
  signIn: amplify.signIn,
  signOut: amplify.signOut,
  signUp: amplify.signUp,
  autoSignIn: amplify.autoSignIn,
  fetchAuthSession: amplify.fetchAuthSession,
}));
vi.mock('aws-amplify/auth/cognito', () => ({
  cognitoUserPoolsTokenProvider: { setKeyValueStorage: amplify.setKeyValueStorage },
}));

const CONFIG = { userPoolId: 'us-east-1_Ficticio01', userPoolClientId: 'clienteficticio123', region: 'us-east-1' };

const NUEVA: CuentaApi = {
  sub: 'sub-nueva',
  correo: 'nueva.persona@ug.demo.test',
  nombre: 'Ana',
  apellido: 'Ficticia',
  universidad: 'UG',
  rol: 'ESTUDIANTE',
  perfil: { carrera: 'Ingeniería en Datos', semestre: 3, intereses: [] },
  esDemo: false,
};

const ERROR_404 = { codigo: 'NO_ENCONTRADO', mensaje: 'No encontrado.', idSolicitud: 'id' };

/** Escribe un formulario válido; `cambios` reemplaza el valor de algún campo (vacío lo deja en blanco). */
async function llenar(usuario: ReturnType<typeof userEvent.setup>, cambios: Partial<Record<string, string>> = {}) {
  const valores: Record<string, string> = {
    Correo: 'Nueva.Persona@UG.demo.test',
    Contraseña: 'claveprueba1',
    Nombre: 'Ana',
    Apellido: 'Ficticia',
    Carrera: 'Ingeniería en Datos',
    'Semestre (1 a 12)': '3',
    ...cambios,
  };
  for (const [etiqueta, valor] of Object.entries(valores)) {
    const campo = await screen.findByLabelText(etiqueta);
    await usuario.clear(campo);
    if (valor) await usuario.type(campo, valor);
  }
}

const crear = (usuario: ReturnType<typeof userEvent.setup>) => usuario.click(screen.getByRole('button', { name: 'Crear cuenta' }));

/** Sesion local real: `fetch` simulado para la Identidad_Local y la API. */
function renderizarLocal(ruta: string, manejadores: Parameters<typeof crearFetchFalso>[0]) {
  const fetch = crearFetchFalso({
    'GET /api/yo': () => respuestaJson(200, NUEVA),
    'GET /api/eventos': () => respuestaJson(200, { eventos: [EVENTO_PUBLICO] }),
    ...manejadores,
  });
  const auth = crearClienteAuthLocal({ baseUrl: '/api', fetch });
  renderizarApp(ruta, { fetch, token: null, auth });
  return fetch;
}

afterEach(() => {
  for (const parte of document.cookie.split(';')) {
    const nombre = parte.split('=')[0]?.trim();
    if (nombre) document.cookie = `${nombre}=; Max-Age=0; Path=/`;
  }
});

// Cada prueba llena seis campos; con todos los workspaces en paralelo superan los 5 s por defecto.
describe('Pantalla /registro', { timeout: 20_000 }, () => {
  it('R2.14 muestra el aviso de demo con los dominios aceptados y enlaza con /ingresar conservando el destino', async () => {
    const usuario = userEvent.setup({ delay: null });
    renderizarLocal('/ingresar?destino=%2Fmis-reservas', {});
    await usuario.click(await screen.findByRole('link', { name: 'Crea tu cuenta' }));

    expect(ubicacionActual()).toBe('/registro?destino=%2Fmis-reservas');
    expect(AVISO_DEMO_REGISTRO).toBe(
      'Pásate es una demo. Solo acepta correos @espol.demo.test, @ug.demo.test o @ucsg.demo.test. No ingreses datos personales reales.',
    );
    expect(screen.getByRole('note').textContent).toBe(AVISO_DEMO_REGISTRO);

    await usuario.click(screen.getByRole('link', { name: 'Ingresa' }));
    expect(ubicacionActual()).toBe('/ingresar?destino=%2Fmis-reservas');
  });

  it('R2.8 R15.3 sin enviar a la API, marca cada campo inválido junto al campo con aria-describedby', async () => {
    const usuario = userEvent.setup({ delay: null });
    const fetch = renderizarLocal('/registro', {});
    await llenar(usuario, { Contraseña: 'corta', Nombre: '', Carrera: 'X', 'Semestre (1 a 12)': '13' });
    await crear(usuario);

    expect(await screen.findByText('Revisa los campos marcados.')).toBeTruthy();
    for (const [etiqueta, mensaje] of [
      ['Contraseña', 'La contraseña debe tener al menos 10 caracteres.'],
      ['Nombre', 'El nombre debe tener entre 1 y 60 caracteres.'],
      ['Carrera', 'La carrera debe tener entre 2 y 80 caracteres.'],
      ['Semestre (1 a 12)', 'El semestre debe ser un número entero entre 1 y 12.'],
    ] as const) {
      const campo = screen.getByLabelText(etiqueta);
      expect(campo.getAttribute('aria-invalid'), etiqueta).toBe('true');
      const ids = (campo.getAttribute('aria-describedby') ?? '').split(' ');
      const textos = ids.map((id) => document.getElementById(id)?.textContent);
      expect(textos, etiqueta).toContain(mensaje);
    }
    expect(screen.getByLabelText('Correo').getAttribute('aria-invalid')).toBeNull();
    expect(fetch.llamadas.filter((l) => l.url.includes('/local/auth/'))).toHaveLength(0);
  });

  it('R2.3 un dominio no permitido se marca en el campo correo con la lista de dominios, sin enviar', async () => {
    const usuario = userEvent.setup({ delay: null });
    const fetch = renderizarLocal('/registro', {});
    await llenar(usuario, { Correo: 'ana@gmail.com' });
    await crear(usuario);

    const correo = screen.getByLabelText('Correo');
    expect(correo.getAttribute('aria-invalid')).toBe('true');
    expect(document.getElementById('error-correo')?.textContent).toBe(MENSAJE_DOMINIO_NO_PERMITIDO);
    expect(MENSAJE_DOMINIO_NO_PERMITIDO).toContain('@espol.demo.test, @ug.demo.test o @ucsg.demo.test');
    expect(fetch.llamadas.filter((l) => l.url.includes('/local/auth/'))).toHaveLength(0);
  });

  it('R2.12 local: tras registrarse abre el destino con la Interfaz_Estudiante sin pedir otro inicio de sesión', async () => {
    const usuario = userEvent.setup({ delay: null });
    const fetch = renderizarLocal('/registro?destino=%2Fcatalogo', {
      'POST /api/local/auth/registro': () => respuestaJson(201, { token: 'tok-nuevo', expiraEn: '2030-01-01T00:00:00.000Z' }),
    });
    await llenar(usuario);
    await crear(usuario);

    expect(await screen.findByRole('heading', { name: 'Catálogo' })).toBeTruthy();
    expect(ubicacionActual()).toBe('/catalogo');
    const menu = screen.getByRole('navigation', { name: 'Principal' });
    expect(within(menu).getByRole('link', { name: 'Mis reservas' })).toBeTruthy();

    const registro = fetch.llamadas.find((l) => l.url === '/api/local/auth/registro');
    expect(JSON.parse(String(registro?.init?.body))).toEqual({
      correo: 'nueva.persona@ug.demo.test',
      contrasena: 'claveprueba1',
      nombre: 'Ana',
      apellido: 'Ficticia',
      carrera: 'Ingeniería en Datos',
      semestre: 3,
    });
    // La Identidad_Local ya guardó carrera y semestre: no hace falta PUT /yo/perfil ni /login.
    expect(fetch.llamadas.map((l) => `${l.metodo} ${l.url}`)).not.toContain('PUT /api/yo/perfil');
    expect(fetch.llamadas.map((l) => l.url)).not.toContain('/api/local/auth/login');
    const yo = fetch.llamadas.find((l) => l.url === '/api/yo');
    expect((yo?.init?.headers as Record<string, string>).Authorization).toBe('Bearer tok-nuevo');
  });

  it('R2.6 local: CORREO_EXISTENTE se muestra en el campo correo', async () => {
    const usuario = userEvent.setup({ delay: null });
    renderizarLocal('/registro', {
      'POST /api/local/auth/registro': () =>
        respuestaJson(409, {
          codigo: 'CORREO_EXISTENTE',
          mensaje: MENSAJE_CORREO_EXISTENTE,
          idSolicitud: 'id',
          campos: [{ campo: 'correo', mensaje: MENSAJE_CORREO_EXISTENTE }],
        }),
    });
    await llenar(usuario);
    await crear(usuario);

    await waitFor(() => expect(document.getElementById('error-correo')?.textContent).toBe(MENSAJE_CORREO_EXISTENTE));
    expect(screen.getByLabelText('Correo').getAttribute('aria-invalid')).toBe('true');
    expect(ubicacionActual()).toBe('/registro');
  });

  it('R2.13 local: TOPE_REGISTROS muestra el aviso de cupo de la demo agotado', async () => {
    const usuario = userEvent.setup({ delay: null });
    renderizarLocal('/registro', {
      'POST /api/local/auth/registro': () => respuestaJson(409, { codigo: 'TOPE_REGISTROS', mensaje: MENSAJE_TOPE_REGISTROS, idSolicitud: 'id' }),
    });
    await llenar(usuario);
    await crear(usuario);

    expect((await screen.findByRole('alert')).textContent).toContain(MENSAJE_TOPE_REGISTROS);
    expect(screen.queryByRole('button', { name: 'Reintentar' })).toBeNull();
  });

  it('R14.5 R14.6 un fallo de red ofrece Reintentar y el reintento completa el registro; el botón se deshabilita mientras envía', async () => {
    const usuario = userEvent.setup({ delay: null });
    let intentos = 0;
    let liberar: () => void = () => {};
    const fetch = crearFetchFalso({
      'GET /api/yo': () => respuestaJson(200, NUEVA),
      'GET /api/eventos': () => respuestaJson(200, { eventos: [EVENTO_PUBLICO] }),
      'POST /api/local/auth/registro': async () => {
        intentos++;
        if (intentos === 1) throw new TypeError('Failed to fetch');
        await new Promise<void>((r) => (liberar = r));
        return respuestaJson(201, { token: 'tok-nuevo', expiraEn: '2030-01-01T00:00:00.000Z' });
      },
    });
    renderizarApp('/registro', { fetch, token: null, auth: crearClienteAuthLocal({ baseUrl: '/api', fetch }) });
    await llenar(usuario);
    await crear(usuario);

    const aviso = await screen.findByRole('alert');
    expect(aviso.textContent).toContain(MENSAJE_SIN_CONEXION);
    await usuario.click(within(aviso).getByRole('button', { name: 'Reintentar' }));
    await waitFor(() => expect(intentos).toBe(2));
    expect((screen.getByRole('button', { name: 'Creando tu cuenta…' }) as HTMLButtonElement).disabled).toBe(true);
    liberar();

    expect(await screen.findByRole('heading', { name: 'Catálogo' })).toBeTruthy();
  });
});

describe('Pantalla /registro con Cognito', { timeout: 20_000 }, () => {
  let conectado: boolean;

  beforeEach(() => {
    conectado = false;
    amplify.signUp.mockResolvedValue({ isSignUpComplete: true, nextStep: { signUpStep: 'DONE' } });
    amplify.signIn.mockImplementation(async () => {
      conectado = true;
      return { isSignedIn: true, nextStep: { signInStep: 'DONE' } };
    });
    amplify.signOut.mockResolvedValue(undefined);
    amplify.fetchAuthSession.mockImplementation(async () =>
      conectado ? { tokens: { accessToken: { toString: () => 'token-cognito' } } } : { tokens: undefined },
    );
  });
  afterEach(() => {
    vi.clearAllMocks();
    amplify.signUp.mockReset();
  });

  function renderizarCognito(perfil: () => Response) {
    const fetch = crearFetchFalso({
      'GET /api/yo': () => respuestaJson(200, NUEVA),
      'GET /api/eventos': () => respuestaJson(200, { eventos: [EVENTO_PUBLICO] }),
      'PUT /api/yo/perfil': perfil,
    });
    const auth: ClienteAuth = crearClienteCognito(CONFIG);
    renderizarApp('/registro', { fetch, token: null, auth });
    return fetch;
  }

  it('R2.1 R2.10 R2.12 signUp → signIn → PUT /yo/perfil con carrera y semestre → Interfaz_Estudiante', async () => {
    const usuario = userEvent.setup({ delay: null });
    const fetch = renderizarCognito(() => respuestaJson(200, NUEVA));
    await llenar(usuario);
    await crear(usuario);

    expect(await screen.findByRole('heading', { name: 'Catálogo' })).toBeTruthy();
    expect(amplify.signUp).toHaveBeenCalledWith({
      username: 'nueva.persona@ug.demo.test',
      password: 'claveprueba1',
      options: { userAttributes: { email: 'nueva.persona@ug.demo.test', given_name: 'Ana', family_name: 'Ficticia' } },
    });
    expect(amplify.signIn).toHaveBeenCalledTimes(1);
    const put = fetch.llamadas.find((l) => l.metodo === 'PUT' && l.url === '/api/yo/perfil');
    expect(JSON.parse(String(put?.init?.body))).toEqual({ carrera: 'Ingeniería en Datos', semestre: 3 });
    expect((put?.init?.headers as Record<string, string>).Authorization).toBe('Bearer token-cognito');
    expect(screen.queryByText(/no pudimos guardar tu carrera y semestre/)).toBeNull();
  });

  it('R2.12 si falla el PUT del perfil, entra igual a la Interfaz_Estudiante con un aviso para completarlo en Mi perfil', async () => {
    const usuario = userEvent.setup({ delay: null });
    renderizarCognito(() => respuestaJson(500, { codigo: 'ERROR_INTERNO', mensaje: 'Error.', idSolicitud: 'id' }));
    await llenar(usuario);
    await crear(usuario);

    expect(await screen.findByRole('heading', { name: 'Catálogo' })).toBeTruthy();
    const aviso = screen.getByText(/no pudimos guardar tu carrera y semestre/).closest('[role="status"]') as HTMLElement;
    expect(within(aviso).getByRole('link', { name: 'Ir a Mi perfil' }).getAttribute('href')).toBe('/perfil');
    await usuario.click(within(aviso).getByRole('button', { name: 'Entendido' }));
    expect(screen.queryByText(/no pudimos guardar tu carrera y semestre/)).toBeNull();
  });

  it('R3.5 R2.12 al guardar carrera y semestre en Mi perfil desaparece el aviso de perfil pendiente', async () => {
    const usuario = userEvent.setup({ delay: null });
    let puts = 0;
    renderizarCognito(() => (++puts === 1 ? respuestaJson(500, { codigo: 'ERROR_INTERNO', mensaje: 'Error.', idSolicitud: 'id' }) : respuestaJson(200, NUEVA)));
    await llenar(usuario);
    await crear(usuario);
    expect(await screen.findByRole('heading', { name: 'Catálogo' })).toBeTruthy();
    await usuario.click(screen.getByRole('link', { name: 'Ir a Mi perfil' }));

    await usuario.click(await screen.findByRole('button', { name: 'Guardar cambios' }));

    expect(await screen.findByText('Perfil guardado.')).toBeTruthy();
    expect(screen.queryByText(/no pudimos guardar tu carrera y semestre/)).toBeNull();
  });

  it('R2.6 UsernameExistsException muestra "Este correo ya tiene una cuenta" en el campo correo', async () => {
    const usuario = userEvent.setup({ delay: null });
    amplify.signUp.mockRejectedValue(Object.assign(new Error('User already exists'), { name: 'UsernameExistsException' }));
    const fetch = renderizarCognito(() => respuestaJson(404, ERROR_404));
    await llenar(usuario);
    await crear(usuario);

    await waitFor(() => expect(document.getElementById('error-correo')?.textContent).toBe(MENSAJE_CORREO_EXISTENTE));
    expect(amplify.signIn).not.toHaveBeenCalled();
    expect(fetch.llamadas).toHaveLength(0);
  });

  it('R2.13 TOPE_REGISTROS del pre-registro muestra el aviso de cupo agotado', async () => {
    const usuario = userEvent.setup({ delay: null });
    amplify.signUp.mockRejectedValue(
      Object.assign(new Error('PreSignUp failed with error TOPE_REGISTROS: El cupo de cuentas de la demo está agotado.'), {
        name: 'UserLambdaValidationException',
      }),
    );
    renderizarCognito(() => respuestaJson(404, ERROR_404));
    await llenar(usuario);
    await crear(usuario);

    expect((await screen.findByRole('alert')).textContent).toContain(MENSAJE_TOPE_REGISTROS);
  });
});
