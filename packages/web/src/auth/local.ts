// ClienteAuth para la Identidad_Local (`/local/auth/*` de la API local).
import { fetchGlobal, pedirJson, type FuncionFetch, type Resultado } from '../api/http';
import { borrarTokenDeCookie, guardarTokenEnCookie, leerTokenDeCookie, type DocumentoCookies } from './cookies';
import type { ClienteAuth } from './tipos';

export interface OpcionesAuthLocal {
  /** URL base de la API, por ejemplo `/api`. */
  baseUrl: string;
  fetch?: FuncionFetch;
  documento?: DocumentoCookies;
}

interface RespuestaLogin {
  token: string;
  expiraEn: string;
}

export function crearClienteAuthLocal({ baseUrl, fetch = fetchGlobal, documento = document }: OpcionesAuthLocal): ClienteAuth {
  /** Envía `cuerpo` a una ruta de la Identidad_Local que responde con un token y lo guarda en la cookie. */
  async function pedirToken(ruta: string, cuerpo: unknown): Promise<Resultado<void>> {
    const r = await pedirJson<RespuestaLogin>(fetch, `${baseUrl}/local/auth/${ruta}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(cuerpo),
    });
    if (!r.ok) return r;
    if (typeof r.datos?.token !== 'string' || r.datos.token === '') {
      return {
        ok: false,
        error: { codigo: 'RESPUESTA_INVALIDA', mensaje: 'No pudimos iniciar sesión. Intenta de nuevo.', idSolicitud: '', estado: 200 },
      };
    }
    guardarTokenEnCookie(r.datos.token, documento);
    return { ok: true, datos: undefined };
  }

  return {
    async registrar(datos) {
      // La Identidad_Local guarda carrera y semestre en el mismo registro y responde con el token.
      const r = await pedirToken('registro', datos);
      return r.ok ? { ok: true, datos: { perfilIncluido: true } } : r;
    },

    iniciarSesion: (correo, contrasena) => pedirToken('login', { correo, contrasena }),

    async cerrarSesion() {
      const token = leerTokenDeCookie(documento);
      try {
        // Revoca el token en la Identidad_Local (Req. 1.12). Si falla la red, igual se borra.
        if (token) {
          await pedirJson<void>(fetch, `${baseUrl}/local/auth/logout`, {
            method: 'POST',
            headers: { Authorization: `Bearer ${token}` },
          });
        }
      } finally {
        borrarTokenDeCookie(documento);
      }
    },

    async obtenerTokenAcceso() {
      return leerTokenDeCookie(documento);
    },
  };
}
