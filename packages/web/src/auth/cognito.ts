// ClienteAuth para Cognito (AWS) con Amplify v6, importado de forma modular y perezosa.
//
// Este módulo no importa Amplify de forma estática: el primer uso (normalmente
// `obtenerTokenAcceso` al cargar la app) hace `import()` de los cuatro subpaquetes, así el
// bundle inicial no incluye Amplify y el modo local nunca lo descarga.
//
// Tokens (Req. 1.3): se guardan en cookies con `CookieStorage` (`Secure`, `SameSite=Strict`,
// `Path=/`, 1 día), nunca en localStorage ni sessionStorage. Limitación conocida y aceptada:
// las cookies las escribe JavaScript, así que no pueden ser HttpOnly. Se compensa con la CSP de
// Amplify Hosting (`script-src 'self'`, sin scripts de terceros), SameSite=Strict y un
// Token_Acceso de 60 minutos (el Token_Refresco dura 8 h y se revoca al cerrar sesión). La
// cookie dura más que el Token_Refresco; pasado ese plazo Cognito rechaza el refresco y la
// sesión termina.
import { CODIGO_CREDENCIALES_INVALIDAS, MENSAJE_CREDENCIALES_INVALIDAS } from '@pasate/core';
import { errorSinConexion, type ErrorCliente, type Resultado } from '../api/http';
import type { ConfigCognito } from '../config';
import type { DocumentoCookies } from './cookies';
import { ErrorSesionTemporal, type ClienteAuth } from './tipos';

/** Prefijo de las claves que Amplify guarda para un cliente de aplicación. */
export function prefijoCookiesCognito(userPoolClientId: string): string {
  return `CognitoIdentityServiceProvider.${userPoolClientId}.`;
}

/** Errores de Cognito que se responden con el mensaje genérico de credenciales (Req. 1.2). */
const ERRORES_CREDENCIALES = new Set(['NotAuthorizedException', 'UserNotFoundException']);

/**
 * Errores de `fetchAuthSession` que significan "no hay sesión": sin usuario autenticado o
 * Token_Refresco rechazado (vencido o revocado). Cualquier otro es un fallo temporal.
 */
const ERRORES_SIN_SESION = new Set(['UserUnAuthenticatedException', 'NotAuthorizedException']);

export const MENSAJE_PASO_ADICIONAL =
  'Esta cuenta necesita un paso adicional (por ejemplo, confirmar el correo o cambiar la contraseña) que la demo no admite. Pide ayuda al equipo de Pásate.';

function errorCredenciales(): ErrorCliente {
  return { codigo: CODIGO_CREDENCIALES_INVALIDAS, mensaje: MENSAJE_CREDENCIALES_INVALIDAS, idSolicitud: '', estado: 401 };
}

function nombreError(e: unknown): string {
  return typeof e === 'object' && e !== null && typeof (e as { name?: unknown }).name === 'string'
    ? (e as { name: string }).name
    : '';
}

async function cargarAmplify(config: ConfigCognito) {
  const [{ Amplify }, auth, { cognitoUserPoolsTokenProvider }, { CookieStorage }] = await Promise.all([
    import('aws-amplify'),
    import('aws-amplify/auth'),
    import('aws-amplify/auth/cognito'),
    import('aws-amplify/utils'),
  ]);
  Amplify.configure({
    Auth: {
      Cognito: {
        userPoolId: config.userPoolId,
        userPoolClientId: config.userPoolClientId,
        loginWith: { email: true },
      },
    },
  });
  // Después de `configure`, que deja localStorage por defecto: se reemplaza por cookies.
  cognitoUserPoolsTokenProvider.setKeyValueStorage(
    new CookieStorage({ secure: true, sameSite: 'strict', path: '/', expires: 1 }),
  );
  return { signIn: auth.signIn, signOut: auth.signOut, fetchAuthSession: auth.fetchAuthSession };
}

type ApiAmplify = Awaited<ReturnType<typeof cargarAmplify>>;

export interface OpcionesClienteCognito {
  /** Para pruebas: `document` donde viven las cookies. */
  documento?: DocumentoCookies;
}

export function crearClienteCognito(config: ConfigCognito, { documento }: OpcionesClienteCognito = {}): ClienteAuth {
  let amplify: Promise<ApiAmplify> | null = null;
  const obtenerAmplify = (): Promise<ApiAmplify> => {
    // Si falla la descarga del chunk, se vuelve a intentar en la siguiente llamada.
    amplify ??= cargarAmplify(config).catch((e: unknown) => {
      amplify = null;
      throw e;
    });
    return amplify;
  };

  /** Borra las cookies de Amplify de este cliente sin depender de Amplify (por si falló). */
  const borrarCookiesLocales = () => {
    const doc = documento ?? globalThis.document;
    if (!doc) return;
    const prefijo = prefijoCookiesCognito(config.userPoolClientId);
    for (const parte of doc.cookie.split(';')) {
      const nombre = parte.split('=')[0]?.trim() ?? '';
      if (nombre === '') continue;
      let decodificado = nombre;
      try {
        decodificado = decodeURIComponent(nombre);
      } catch {
        // Nombre con codificación inválida: se compara tal cual.
      }
      if (decodificado.startsWith(prefijo)) {
        doc.cookie = `${nombre}=; Max-Age=0; Path=/; Secure; SameSite=Strict`;
      }
    }
  };

  /** Descarta un intento de inicio de sesión incompleto o una sesión previa. Nunca lanza. */
  const descartarSesion = async (api: ApiAmplify) => {
    try {
      await api.signOut();
    } catch {
      // Se limpia abajo.
    }
    borrarCookiesLocales();
  };

  const intentarSignIn = (api: ApiAmplify, correo: string, contrasena: string) =>
    api.signIn({ username: correo, password: contrasena, options: { authFlowType: 'USER_SRP_AUTH' } });

  return {
    async iniciarSesion(correo, contrasena): Promise<Resultado<void>> {
      let api: ApiAmplify;
      try {
        api = await obtenerAmplify();
      } catch {
        return { ok: false, error: errorSinConexion() };
      }
      try {
        let salida;
        try {
          salida = await intentarSignIn(api, correo, contrasena);
        } catch (e) {
          // Quedaban tokens de una sesión anterior: se descartan y se reintenta una vez.
          if (nombreError(e) !== 'UserAlreadyAuthenticatedException') throw e;
          await descartarSesion(api);
          salida = await intentarSignIn(api, correo, contrasena);
        }
        if (salida.nextStep.signInStep !== 'DONE') {
          await descartarSesion(api);
          return {
            ok: false,
            error: { codigo: 'PASO_ADICIONAL_REQUERIDO', mensaje: MENSAJE_PASO_ADICIONAL, idSolicitud: '', estado: 0 },
          };
        }
        return { ok: true, datos: undefined };
      } catch (e) {
        if (ERRORES_CREDENCIALES.has(nombreError(e))) return { ok: false, error: errorCredenciales() };
        return { ok: false, error: errorSinConexion() };
      }
    },

    async cerrarSesion() {
      try {
        // Sin `global`: Amplify llama a RevokeToken con el Token_Refresco (EnableTokenRevocation
        // en el cliente de aplicación) y borra los tokens del almacenamiento (Req. 1.12).
        const api = await obtenerAmplify();
        await api.signOut();
      } catch {
        // Sin red o sin Amplify: igual se borran los tokens del navegador.
      } finally {
        borrarCookiesLocales();
      }
    },

    async obtenerTokenAcceso() {
      let api: ApiAmplify;
      try {
        api = await obtenerAmplify();
      } catch (e) {
        // No se descargó Amplify: no se sabe si hay sesión. Se reintenta en la siguiente llamada.
        throw new ErrorSesionTemporal({ cause: e });
      }
      try {
        // Amplify refresca el Token_Acceso con el Token_Refresco si venció. Sin tokens devuelve
        // `tokens: undefined`; si Cognito rechaza el refresco, Amplify devuelve sin tokens o lanza
        // NotAuthorizedException.
        const sesion = await api.fetchAuthSession();
        return sesion.tokens?.accessToken.toString() ?? null;
      } catch (e) {
        if (ERRORES_SIN_SESION.has(nombreError(e))) return null;
        // Red u otro fallo: la sesión puede seguir siendo válida y las cookies se conservan.
        throw new ErrorSesionTemporal({ cause: e });
      }
    },
  };
}
