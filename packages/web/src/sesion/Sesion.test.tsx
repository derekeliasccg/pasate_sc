// Sesion con el ClienteAuth de Cognito real y Amplify reemplazado por dobles (revisión 9.6):
// un fallo temporal al leer el token no cierra la sesión ni borra las cookies; solo "no hay
// sesión" o un 401 real de la API llevan a /ingresar.
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, useLocation } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { crearClienteApi } from '../api/cliente';
import { MENSAJE_SIN_CONEXION } from '../api/http';
import { RutasApp } from '../App';
import { crearClienteCognito, prefijoCookiesCognito } from '../auth/cognito';
import { crearFetchFalso, ESTUDIANTE_UG, EVENTO_PUBLICO, respuestaJson } from '../prueba/apoyo';
import { ProveedorSesion } from './Sesion';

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
const COOKIE_REFRESCO = `${prefijoCookiesCognito(CONFIG.userPoolClientId)}est1.refreshToken`;
const CON_TOKEN = { tokens: { accessToken: { toString: () => 'token-acceso' } } };

function errorRed(): Error {
  return Object.assign(new Error('NetworkError: detalle interno'), { name: 'NetworkError' });
}

function SondaUbicacion() {
  const { pathname } = useLocation();
  return <span data-testid="ubicacion">{pathname}</span>;
}

function renderizar(ruta: string) {
  const fetch = crearFetchFalso({
    'GET /api/yo': () => respuestaJson(200, ESTUDIANTE_UG),
    'GET /api/eventos': () => respuestaJson(200, { eventos: [EVENTO_PUBLICO] }),
  });
  const auth = crearClienteCognito(CONFIG);
  const api = crearClienteApi({ baseUrl: '/api', auth, fetch });
  render(
    <ProveedorSesion servicios={{ auth, api, esperar: async () => {} }}>
      <MemoryRouter initialEntries={[ruta]}>
        <RutasApp />
        <SondaUbicacion />
      </MemoryRouter>
    </ProveedorSesion>,
  );
  return fetch;
}

const ubicacion = () => screen.getByTestId('ubicacion').textContent;
const bearer = (fetch: ReturnType<typeof crearFetchFalso>) =>
  fetch.llamadas.map((l) => (l.init?.headers as Record<string, string>).Authorization);

describe('Sesion ante fallos al leer el token (Cognito)', () => {
  beforeEach(() => {
    amplify.signOut.mockResolvedValue(undefined);
    document.cookie = `${COOKIE_REFRESCO}=refresco; Path=/`;
  });
  afterEach(() => {
    vi.clearAllMocks();
    amplify.fetchAuthSession.mockReset();
    for (const parte of document.cookie.split(';')) {
      const nombre = parte.split('=')[0]?.trim();
      if (nombre) document.cookie = `${nombre}=; Max-Age=0; Path=/`;
    }
  });

  it('R14.5 al arrancar con un fallo temporal muestra Reintentar sin el formulario y conserva las cookies; el reintento recupera la sesión sin nuevo login', async () => {
    amplify.fetchAuthSession.mockRejectedValueOnce(errorRed()).mockResolvedValue(CON_TOKEN);
    const fetch = renderizar('/catalogo');

    const aviso = await screen.findByRole('alert');
    expect(aviso.textContent).toContain(MENSAJE_SIN_CONEXION);
    expect(screen.queryByLabelText('Correo')).toBeNull();
    expect(ubicacion()).toBe('/catalogo');
    expect(document.cookie).toContain(`${COOKIE_REFRESCO}=refresco`);
    expect(amplify.signOut).not.toHaveBeenCalled();
    expect(fetch.llamadas).toHaveLength(0);

    await userEvent.click(within(aviso).getByRole('button', { name: 'Reintentar' }));

    expect(await screen.findByRole('link', { name: EVENTO_PUBLICO.titulo })).toBeTruthy();
    expect(ubicacion()).toBe('/catalogo');
    expect(amplify.signIn).not.toHaveBeenCalled();
    expect(bearer(fetch)).toEqual(['Bearer token-acceso', 'Bearer token-acceso']);
    expect(document.cookie).toContain(`${COOKIE_REFRESCO}=refresco`);
  });

  it('R14.5 con la sesión activa, un fallo temporal en una pantalla no envía la solicitud ni cierra la sesión', async () => {
    // Arranque (token y /yo) correcto; falla la lectura del token para el Catálogo y luego se recupera.
    amplify.fetchAuthSession
      .mockResolvedValueOnce(CON_TOKEN)
      .mockResolvedValueOnce(CON_TOKEN)
      .mockRejectedValueOnce(errorRed())
      .mockResolvedValue(CON_TOKEN);
    const fetch = renderizar('/catalogo');

    const aviso = await screen.findByRole('alert');
    expect(aviso.textContent).toContain(MENSAJE_SIN_CONEXION);
    expect(screen.getByRole('button', { name: 'Cerrar sesión' })).toBeTruthy();
    expect(fetch.llamadas.map((l) => l.url)).toEqual(['/api/yo']);
    expect(amplify.signOut).not.toHaveBeenCalled();
    expect(document.cookie).toContain(`${COOKIE_REFRESCO}=refresco`);

    await userEvent.click(within(aviso).getByRole('button', { name: 'Reintentar' }));

    expect(await screen.findByRole('link', { name: EVENTO_PUBLICO.titulo })).toBeTruthy();
    expect(bearer(fetch)).toEqual(['Bearer token-acceso', 'Bearer token-acceso']);
  });

  it('R7.1 sin tokens guardados lleva a /ingresar', async () => {
    amplify.fetchAuthSession.mockResolvedValue({ tokens: undefined });
    renderizar('/catalogo');
    expect(await screen.findByLabelText('Correo')).toBeTruthy();
    expect(ubicacion()).toBe('/ingresar');
  });

  it('R7.1 un refresco rechazado por Cognito (NotAuthorizedException) lleva a /ingresar', async () => {
    amplify.fetchAuthSession.mockRejectedValue(
      Object.assign(new Error('Refresh Token has been revoked'), { name: 'NotAuthorizedException' }),
    );
    renderizar('/catalogo');
    expect(await screen.findByLabelText('Correo')).toBeTruthy();
    await waitFor(() => expect(ubicacion()).toBe('/ingresar'));
  });
});
