// Apoyo para las pruebas de la web: un `fetch` simulado por ruta, una identidad en memoria y
// datos de ejemplo con la forma exacta de las respuestas de la API.
import { render, screen } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router';
import { crearClienteApi } from '../api/cliente';
import type { FuncionFetch } from '../api/http';
import type { CuentaApi, EventoApi } from '../api/tipos';
import { RutasApp } from '../App';
import type { ClienteAuth } from '../auth/tipos';
import { ProveedorSesion } from '../sesion/Sesion';

export interface Llamada {
  metodo: string;
  url: string;
  init: RequestInit | undefined;
}

type Manejador = (init: RequestInit | undefined) => Response | Promise<Response>;

export function respuestaJson(estado: number, cuerpo?: unknown): Response {
  if (cuerpo === undefined) return new Response(null, { status: estado });
  return new Response(JSON.stringify(cuerpo), { status: estado, headers: { 'Content-Type': 'application/json' } });
}

/** `fetch` simulado: claves `"MÉTODO /ruta"`. Lo no definido responde 404 con Respuesta_Error. */
export function crearFetchFalso(manejadores: Record<string, Manejador>): FuncionFetch & { llamadas: Llamada[] } {
  const llamadas: Llamada[] = [];
  const fn = async (url: string, init?: RequestInit) => {
    const metodo = init?.method ?? 'GET';
    llamadas.push({ metodo, url, init });
    const manejador = manejadores[`${metodo} ${url}`];
    if (!manejador) return respuestaJson(404, { codigo: 'NO_ENCONTRADO', mensaje: 'Recurso no encontrado.', idSolicitud: 'id-prueba' });
    return manejador(init);
  };
  return Object.assign(fn, { llamadas });
}

/** ClienteAuth en memoria para las pruebas de pantallas. */
export function crearAuthEnMemoria(tokenInicial: string | null): ClienteAuth {
  let token = tokenInicial;
  return {
    async registrar() {
      token = 'token-prueba';
      return { ok: true, datos: { perfilIncluido: true } };
    },
    async iniciarSesion() {
      token = 'token-prueba';
      return { ok: true, datos: undefined };
    },
    async cerrarSesion() {
      token = null;
    },
    async obtenerTokenAcceso() {
      return token;
    },
  };
}

export const ESTUDIANTE_UG: CuentaApi = {
  sub: 'demo-est-ug-1',
  correo: 'est1@ug.demo.test',
  nombre: 'Lucía',
  apellido: 'Prueba',
  universidad: 'UG',
  rol: 'ESTUDIANTE',
  perfil: { carrera: 'Ingeniería', semestre: 5, intereses: [] },
  esDemo: true,
};

export const ORGANIZADOR_ESPOL: CuentaApi = {
  sub: 'demo-org-espol',
  correo: 'org@espol.demo.test',
  nombre: 'Mateo',
  apellido: 'Prueba',
  universidad: 'ESPOL',
  rol: 'ORGANIZADOR',
  clubId: 'demo-club-espol-robotica',
  perfil: { intereses: [] },
  esDemo: true,
};

export const EVENTO_PUBLICO: EventoApi = {
  id: 'evt-1',
  titulo: 'Taller de robótica básica',
  descripcion: 'Armamos un robot seguidor de línea paso a paso.',
  facilitador: { nombre: 'Ana Ficticia', resena: 'Ingeniera de demostración.' },
  inicio: '2030-01-10T15:00:00.000Z',
  fin: '2030-01-10T17:00:00.000Z',
  modalidad: 'PRESENCIAL',
  sede: { campus: 'Campus Prosperina', lugar: 'Edificio 11, aula 201' },
  instrucciones: 'Ingresa por la garita principal con tu cédula.',
  aforo: 20,
  politica: 'PUBLICO_GENERAL',
  invitadas: [],
  cupoExterno: 5,
  cupoInterno: 15,
  disponibles: { internos: 15, externos: 5 },
  club: { id: 'demo-club-espol-robotica', nombre: 'Club de Robótica Ficticio', tipo: 'CLUB' },
  universidadAnfitriona: 'ESPOL',
  esDemo: true,
  elegibilidad: { estado: 'PUEDE_RESERVAR', tipo: 'EXTERNA', disponibles: 5 },
};

/** Muestra la ruta actual del router (ruta + consulta) para que las pruebas la comprueben. */
function SondaUbicacion() {
  const { pathname, search } = useLocation();
  return (
    <span hidden data-testid="ubicacion">
      {`${pathname}${search}`}
    </span>
  );
}

/** Ruta actual del router de `renderizarApp`. */
export const ubicacionActual = () => screen.getByTestId('ubicacion').textContent;

/** `esperar` por defecto no duerme, para que las reconsultas no alarguen las pruebas. */
export function renderizarApp(
  ruta: string,
  opciones: { fetch: FuncionFetch; token: string | null; esperar?: (ms: number) => Promise<void>; auth?: ClienteAuth },
) {
  const auth = opciones.auth ?? crearAuthEnMemoria(opciones.token);
  const api = crearClienteApi({ baseUrl: '/api', auth, fetch: opciones.fetch });
  const esperar = opciones.esperar ?? (async () => {});
  return render(
    <ProveedorSesion servicios={{ auth, api, esperar }}>
      <MemoryRouter initialEntries={[ruta]}>
        <RutasApp />
        <SondaUbicacion />
      </MemoryRouter>
    </ProveedorSesion>,
  );
}
