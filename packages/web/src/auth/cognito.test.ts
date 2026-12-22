import { CookieStorage } from 'aws-amplify/utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  CODIGO_CREDENCIALES_INVALIDAS,
  MENSAJE_CREDENCIALES_INVALIDAS,
  MENSAJE_CORREO_EXISTENTE,
  MENSAJE_CORREO_RESERVADO,
  MENSAJE_DOMINIO_NO_PERMITIDO,
  MENSAJE_TOPE_REGISTROS,
} from '@pasate/core';
import { MENSAJE_SIN_CONEXION } from '../api/http';
import { crearClienteCognito, MENSAJE_CONTRASENA_COGNITO, MENSAJE_PASO_ADICIONAL, prefijoCookiesCognito } from './cognito';
import { CODIGO_CUENTA_CREADA_SIN_SESION, ErrorSesionTemporal } from './tipos';

// Amplify se reemplaza por dobles: ninguna prueba contacta con Cognito. `aws-amplify/utils`
// es el real, para comprobar las cookies que escribe `CookieStorage` en jsdom.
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
const HECHO = { isSignedIn: true, nextStep: { signInStep: 'DONE' } };

function errorCognito(name: string): Error {
  return Object.assign(new Error(`${name}: detalle interno`), { name });
}

/** Instancia de `CookieStorage` que el cliente entregó a Amplify. */
function almacenEntregado(): CookieStorage {
  const almacen: unknown = amplify.setKeyValueStorage.mock.calls[0]?.[0];
  expect(almacen).toBeInstanceOf(CookieStorage);
  return almacen as CookieStorage;
}

describe('ClienteAuth de Cognito', () => {
  beforeEach(() => {
    amplify.signIn.mockResolvedValue(HECHO);
    amplify.signOut.mockResolvedValue(undefined);
    amplify.fetchAuthSession.mockResolvedValue({ tokens: undefined });
  });
  afterEach(() => {
    vi.clearAllMocks();
    vi.restoreAllMocks();
    for (const parte of document.cookie.split(';')) {
      const nombre = parte.split('=')[0]?.trim();
      if (nombre) document.cookie = `${nombre}=; Max-Age=0; Path=/`;
    }
  });

  it('R1.3 configura Amplify con el pool y guarda los tokens en cookies Secure y SameSite=Strict', async () => {
    const setItem = vi.spyOn(Storage.prototype, 'setItem');
    const auth = crearClienteCognito(CONFIG);
    // Carga perezosa: nada de Amplify hasta el primer uso.
    expect(amplify.configure).not.toHaveBeenCalled();

    await auth.iniciarSesion('est1@ug.demo.test', 'clave-de-prueba-1');
    await auth.obtenerTokenAcceso();

    expect(amplify.configure).toHaveBeenCalledTimes(1);
    expect(amplify.configure).toHaveBeenCalledWith({
      Auth: { Cognito: { userPoolId: CONFIG.userPoolId, userPoolClientId: CONFIG.userPoolClientId, loginWith: { email: true } } },
    });
    expect(amplify.setKeyValueStorage).toHaveBeenCalledTimes(1);
    const almacen = almacenEntregado();
    expect(almacen).toMatchObject({ secure: true, sameSite: 'strict', path: '/', expires: 1 });

    // Lo que Amplify guarde con ese almacén queda en una cookie, no en localStorage ni sessionStorage.
    const clave = `${prefijoCookiesCognito(CONFIG.userPoolClientId)}est1.accessToken`;
    await almacen.setItem(clave, 'token-de-prueba');
    expect(document.cookie).toContain('token-de-prueba');
    expect(await almacen.getItem(clave)).toBe('token-de-prueba');
    expect(setItem).not.toHaveBeenCalled();
    expect(localStorage.length).toBe(0);
    expect(sessionStorage.length).toBe(0);
  });

  it('R1.1 inicia sesión con SRP y entrega el Token_Acceso (no el de ID)', async () => {
    amplify.fetchAuthSession.mockResolvedValue({
      tokens: { accessToken: { toString: () => 'token-acceso' }, idToken: { toString: () => 'token-id' } },
    });
    const auth = crearClienteCognito(CONFIG);

    expect(await auth.iniciarSesion('est1@ug.demo.test', 'clave-de-prueba-1')).toEqual({ ok: true, datos: undefined });
    expect(amplify.signIn).toHaveBeenCalledWith({
      username: 'est1@ug.demo.test',
      password: 'clave-de-prueba-1',
      options: { authFlowType: 'USER_SRP_AUTH' },
    });
    expect(await auth.obtenerTokenAcceso()).toBe('token-acceso');
  });

  it('R1.1 sin tokens, sin usuario autenticado o con el refresco rechazado, obtenerTokenAcceso devuelve null', async () => {
    const auth = crearClienteCognito(CONFIG);
    expect(await auth.obtenerTokenAcceso()).toBeNull();
    for (const nombre of ['UserUnAuthenticatedException', 'NotAuthorizedException']) {
      amplify.fetchAuthSession.mockRejectedValueOnce(errorCognito(nombre));
      expect(await auth.obtenerTokenAcceso()).toBeNull();
    }
  });

  it('R14.5 un fallo de red al leer el token lanza ErrorSesionTemporal, conserva las cookies y el reintento entrega el token', async () => {
    const auth = crearClienteCognito(CONFIG);
    const cookie = `${prefijoCookiesCognito(CONFIG.userPoolClientId)}est1.refreshToken`;
    document.cookie = `${cookie}=refresco; Path=/`;
    amplify.fetchAuthSession
      .mockRejectedValueOnce(errorCognito('NetworkError'))
      .mockResolvedValueOnce({ tokens: { accessToken: { toString: () => 'token-acceso' } } });

    await expect(auth.obtenerTokenAcceso()).rejects.toBeInstanceOf(ErrorSesionTemporal);
    expect(document.cookie).toContain(`${cookie}=refresco`);
    expect(amplify.signOut).not.toHaveBeenCalled();

    expect(await auth.obtenerTokenAcceso()).toBe('token-acceso');
  });

  it('R14.5 si no se pudo cargar Amplify, obtenerTokenAcceso lanza ErrorSesionTemporal y la siguiente llamada lo vuelve a cargar', async () => {
    amplify.configure.mockImplementationOnce(() => {
      throw new TypeError('Failed to fetch dynamically imported module');
    });
    amplify.fetchAuthSession.mockResolvedValue({ tokens: { accessToken: { toString: () => 'token-acceso' } } });
    const auth = crearClienteCognito(CONFIG);

    await expect(auth.obtenerTokenAcceso()).rejects.toBeInstanceOf(ErrorSesionTemporal);
    expect(await auth.obtenerTokenAcceso()).toBe('token-acceso');
    expect(amplify.configure).toHaveBeenCalledTimes(2);
  });

  it('R1.2 las credenciales inválidas dan el mismo mensaje genérico que la Identidad_Local', async () => {
    const auth = crearClienteCognito(CONFIG);
    for (const nombre of ['NotAuthorizedException', 'UserNotFoundException']) {
      amplify.signIn.mockRejectedValueOnce(errorCognito(nombre));
      const r = await auth.iniciarSesion('nadie@ug.demo.test', 'clave-de-prueba-1');
      expect(r).toEqual({
        ok: false,
        error: { codigo: CODIGO_CREDENCIALES_INVALIDAS, mensaje: MENSAJE_CREDENCIALES_INVALIDAS, idSolicitud: '', estado: 401 },
      });
    }
    expect(MENSAJE_CREDENCIALES_INVALIDAS).toBe('Correo o contraseña incorrectos.');

    amplify.signIn.mockRejectedValueOnce(errorCognito('NetworkError'));
    const r = await auth.iniciarSesion('est1@ug.demo.test', 'clave-de-prueba-1');
    expect(r).toMatchObject({ ok: false, error: { codigo: 'SIN_CONEXION', mensaje: MENSAJE_SIN_CONEXION } });
  });

  it('R1.1 un paso adicional (p. ej. cambiar la contraseña) cierra el intento con un error claro', async () => {
    amplify.signIn.mockResolvedValue({ isSignedIn: false, nextStep: { signInStep: 'CONFIRM_SIGN_IN_WITH_NEW_PASSWORD_REQUIRED' } });
    const auth = crearClienteCognito(CONFIG);

    const r = await auth.iniciarSesion('est1@ug.demo.test', 'clave-de-prueba-1');

    expect(r).toEqual({
      ok: false,
      error: { codigo: 'PASO_ADICIONAL_REQUERIDO', mensaje: MENSAJE_PASO_ADICIONAL, idSolicitud: '', estado: 0 },
    });
    expect(amplify.signOut).toHaveBeenCalledTimes(1);
  });

  it('R1.1 si quedaba una sesión anterior, la descarta y vuelve a intentar una vez', async () => {
    amplify.signIn.mockRejectedValueOnce(errorCognito('UserAlreadyAuthenticatedException')).mockResolvedValueOnce(HECHO);
    const auth = crearClienteCognito(CONFIG);

    expect(await auth.iniciarSesion('est1@ug.demo.test', 'clave-de-prueba-1')).toEqual({ ok: true, datos: undefined });
    expect(amplify.signOut).toHaveBeenCalledTimes(1);
    expect(amplify.signIn).toHaveBeenCalledTimes(2);
  });

  it('R1.12 cerrar sesión llama a signOut local (revoca el Token_Refresco), sin cierre global', async () => {
    const auth = crearClienteCognito(CONFIG);
    await auth.cerrarSesion();
    expect(amplify.signOut).toHaveBeenCalledTimes(1);
    expect(amplify.signOut.mock.calls[0]).toEqual([]);
  });

  it('R1.12 si signOut falla por la red, los tokens del navegador se borran igual', async () => {
    const auth = crearClienteCognito(CONFIG);
    await auth.obtenerTokenAcceso();
    const almacen = almacenEntregado();
    const prefijo = prefijoCookiesCognito(CONFIG.userPoolClientId);
    await almacen.setItem(`${prefijo}est1.accessToken`, 'acceso');
    await almacen.setItem(`${prefijo}est1.refreshToken`, 'refresco');
    await almacen.setItem(`${prefijo}LastAuthUser`, 'est1');
    document.cookie = 'ajena=1; Path=/';
    amplify.signOut.mockRejectedValue(errorCognito('NetworkError'));

    await expect(auth.cerrarSesion()).resolves.toBeUndefined();

    expect(document.cookie).not.toContain('CognitoIdentityServiceProvider');
    expect(await almacen.getItem(`${prefijo}est1.refreshToken`)).toBeNull();
    expect(document.cookie).toContain('ajena=1');
  });
});

describe('Registro con Cognito', () => {
  const DATOS = { correo: 'nueva@ug.demo.test', contrasena: 'claveprueba1', nombre: 'Ana', apellido: 'Ficticia', carrera: 'Datos', semestre: 3 };
  const HECHO_SIGNUP = { isSignUpComplete: true, nextStep: { signUpStep: 'DONE' } };

  beforeEach(() => {
    amplify.signUp.mockResolvedValue(HECHO_SIGNUP);
    amplify.signIn.mockResolvedValue(HECHO);
    amplify.signOut.mockResolvedValue(undefined);
  });
  afterEach(() => {
    vi.clearAllMocks();
    amplify.signUp.mockReset();
    amplify.signIn.mockReset();
    amplify.autoSignIn.mockReset();
  });

  it('R2.1 R2.10 R2.12 signUp solo con correo, nombre y apellido; luego inicia sesión con SRP y pide guardar el perfil', async () => {
    const auth = crearClienteCognito(CONFIG);
    expect(await auth.registrar(DATOS)).toEqual({ ok: true, datos: { perfilIncluido: false } });
    expect(amplify.signUp).toHaveBeenCalledWith({
      username: 'nueva@ug.demo.test',
      password: 'claveprueba1',
      options: { userAttributes: { email: 'nueva@ug.demo.test', given_name: 'Ana', family_name: 'Ficticia' } },
    });
    expect(amplify.signIn).toHaveBeenCalledWith({
      username: 'nueva@ug.demo.test',
      password: 'claveprueba1',
      options: { authFlowType: 'USER_SRP_AUTH' },
    });
  });

  it('R2.12 con COMPLETE_AUTO_SIGN_IN usa autoSignIn sin un segundo signIn', async () => {
    amplify.signUp.mockResolvedValue({ isSignUpComplete: true, nextStep: { signUpStep: 'COMPLETE_AUTO_SIGN_IN' } });
    amplify.autoSignIn.mockResolvedValue(HECHO);
    const auth = crearClienteCognito(CONFIG);
    expect(await auth.registrar(DATOS)).toEqual({ ok: true, datos: { perfilIncluido: false } });
    expect(amplify.autoSignIn).toHaveBeenCalledTimes(1);
    expect(amplify.signIn).not.toHaveBeenCalled();
  });

  it('R2.12 si la Cuenta se crea pero el inicio de sesión falla, avisa que debe ingresar', async () => {
    amplify.signIn.mockRejectedValue(errorCognito('NetworkError'));
    const auth = crearClienteCognito(CONFIG);
    expect(await auth.registrar(DATOS)).toMatchObject({ ok: false, error: { codigo: CODIGO_CUENTA_CREADA_SIN_SESION } });
  });

  it('R2.4 si Cognito pide confirmar el correo, responde PASO_ADICIONAL_REQUERIDO sin iniciar sesión', async () => {
    amplify.signUp.mockResolvedValue({ isSignUpComplete: false, nextStep: { signUpStep: 'CONFIRM_SIGN_UP' } });
    const auth = crearClienteCognito(CONFIG);
    expect(await auth.registrar(DATOS)).toMatchObject({ ok: false, error: { codigo: 'PASO_ADICIONAL_REQUERIDO' } });
    expect(amplify.signIn).not.toHaveBeenCalled();
  });

  const lambda = (mensaje: string) => Object.assign(new Error(mensaje), { name: 'UserLambdaValidationException' });

  it.each([
    [
      'R2.3 DOMINIO_NO_PERMITIDO del pre-registro → error en correo con la lista de dominios',
      lambda('PreSignUp failed with error DOMINIO_NO_PERMITIDO: Usa un correo @espol.demo.test.'),
      { codigo: 'DOMINIO_NO_PERMITIDO', campos: [{ campo: 'correo', mensaje: MENSAJE_DOMINIO_NO_PERMITIDO }] },
    ],
    [
      'R2.3 CORREO_RESERVADO del pre-registro → error en correo',
      lambda('PreSignUp failed with error CORREO_RESERVADO: Este correo está reservado.'),
      { codigo: 'CORREO_RESERVADO', campos: [{ campo: 'correo', mensaje: MENSAJE_CORREO_RESERVADO }] },
    ],
    [
      'R2.13 TOPE_REGISTROS del pre-registro → aviso de cupo agotado sin campos',
      lambda('PreSignUp failed with error TOPE_REGISTROS: El cupo de cuentas de la demo está agotado.'),
      { codigo: 'TOPE_REGISTROS', mensaje: MENSAJE_TOPE_REGISTROS },
    ],
    [
      'R2.6 UsernameExistsException → "Este correo ya tiene una cuenta" en correo',
      errorCognito('UsernameExistsException'),
      { codigo: 'CORREO_EXISTENTE', campos: [{ campo: 'correo', mensaje: MENSAJE_CORREO_EXISTENTE }] },
    ],
    [
      'R2.7 InvalidPasswordException → error en contraseña',
      errorCognito('InvalidPasswordException'),
      { codigo: 'VALIDACION', campos: [{ campo: 'contrasena', mensaje: MENSAJE_CONTRASENA_COGNITO }] },
    ],
    ['R14.5 otro error → SIN_CONEXION', errorCognito('NetworkError'), { codigo: 'SIN_CONEXION', mensaje: MENSAJE_SIN_CONEXION }],
    ['R14.5 otro error de Lambda → SIN_CONEXION', lambda('PostConfirmation failed with error ATRIBUTOS_INCOMPLETOS.'), { codigo: 'SIN_CONEXION' }],
  ])('%s', async (_caso, error, esperado) => {
    amplify.signUp.mockRejectedValue(error);
    const auth = crearClienteCognito(CONFIG);
    const r = await auth.registrar(DATOS);
    expect(r).toMatchObject({ ok: false, error: esperado });
    if (!r.ok && !('campos' in esperado)) expect(r.error.campos).toBeUndefined();
    expect(amplify.signIn).not.toHaveBeenCalled();
  });
});
