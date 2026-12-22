// Prueba_Humo contra la Infraestructura_AWS desplegada (Req. 21.1, 21.4–21.6).
//
// Pasos, en orden; el primero que falla detiene la prueba (Req. 21.5):
//  0. contraseña demo          `validarContrasenaDemo`; si falla, termina sin solicitudes ni reset.
//  1. salud                    GET /salud responde 200.
//  2. sesión estudiante        SRP en Cognito con Lucía Mendoza (UG).
//  3. sesión organizadora      SRP en Cognito con Valeria Ortiz (ESPOL, club anfitrión).
//  4. perfil estudiante        GET /yo: Rol ESTUDIANTE y Universidad UG.
//  5. perfil organizadora      GET /yo: Rol ORGANIZADOR, ESPOL y su club.
//  6. conteos iniciales        GET /club/eventos/<evento>/reservas del evento demo con UG invitada.
//  7. reserva                  POST /eventos/<evento>/reservas de la estudiante → 201 EXTERNA.
//  8. conteos del panel        La organizadora ve la Reserva_Externa de UG sumada y a la estudiante.
//  9. eventos para medir       La organizadora publica 51 eventos temporales (Publico_General, 1 cupo externo).
// 10. p95 de reserva           1 reserva de calentamiento y 50 reservas secuenciales medidas, una por
//                              evento temporal: cada una es una creación real de Reserva (201) por la
//                              transacción condicional. p95 (rango más cercano) < 1000 ms (Req. 21.1).
// Siempre que se pasó el paso 0, en `finally`: restablecimiento de los datos demo en AWS
// (Req. 21.6), que borra los eventos temporales y las reservas de la prueba.
//
// Las solicitudes POST y PUT llevan `Origin: <WebUrl>`, como la web. Nunca se imprimen tokens,
// contraseñas ni correos; los errores muestran el estado, el `codigo` y el `idSolicitud`.
import { partesLocales, type ConteosEvento } from '@pasate/core';
import { ID_CLUB, ID_EVENTO } from '../datos-demo';
import { validarContrasenaDemo } from './cli';
import type { SalidasPasate } from './salidas';

/** Paso previo: la contraseña demo debe ser válida para Cognito antes de cualquier solicitud. */
export const PASO_CONTRASENA = 'contraseña demo';

export const CORREO_ESTUDIANTE = 'lucia.mendoza@ug.demo.test';
export const CORREO_ORGANIZADORA = 'valeria.ortiz@espol.demo.test';
/** Evento demo de ESPOL con UG invitada y un Cupo_Externo libre (Req. 4.7). */
export const EVENTO_RESERVA = ID_EVENTO.espolInvitadasUg;
export const SOLICITUDES_P95 = 50;
export const UMBRAL_P95_MS = 1000;

export type FetchHumo = (
  url: string,
  init: { method: string; headers: Record<string, string>; body?: string },
) => Promise<{ status: number; text(): Promise<string> }>;

export interface DependenciasHumo {
  salidas: Pick<SalidasPasate, 'apiUrl' | 'webUrl'>;
  contrasena: string;
  /** Inicia sesión en Cognito y devuelve el Token_Acceso. */
  iniciarSesion: (correo: string, contrasena: string) => Promise<string>;
  fetch: FetchHumo;
  /** Restablece los datos demo (sin confirmación). */
  restablecer: () => Promise<void>;
  /** Milisegundos de alta resolución (p. ej. `performance.now`). */
  medir?: () => number;
  ahora?: () => Date;
  log?: (linea: string) => void;
  solicitudesP95?: number;
}

export interface ResultadoHumo {
  ok: boolean;
  pasoFallido?: string;
  mensaje?: string;
  p95Ms?: number;
}

/** Percentil por rango más cercano: el valor en la posición ⌈p·n⌉ de la lista ordenada. */
export function percentil(valores: readonly number[], p: number): number {
  if (valores.length === 0) throw new Error('No hay valores para calcular el percentil.');
  const ordenados = [...valores].sort((a, b) => a - b);
  const indice = Math.min(ordenados.length, Math.max(1, Math.ceil(p * ordenados.length))) - 1;
  return ordenados[indice] as number;
}

export function codigoSalida(r: ResultadoHumo): number {
  return r.ok ? 0 : 1;
}

class FalloPaso extends Error {}

interface Respuesta {
  estado: number;
  cuerpo: Record<string, any>;
}

function describir(r: Respuesta): string {
  const codigo = typeof r.cuerpo.codigo === 'string' ? ` ${r.cuerpo.codigo}` : '';
  const id = typeof r.cuerpo.idSolicitud === 'string' ? ` (idSolicitud ${r.cuerpo.idSolicitud})` : '';
  return `${r.estado}${codigo}${id}`;
}

function exigir(condicion: boolean, mensaje: string): asserts condicion {
  if (!condicion) throw new FalloPaso(mensaje);
}

function exigirEstado(r: Respuesta, esperado: number, que: string): void {
  exigir(r.estado === esperado, `${que}: se esperaba ${esperado} y se recibió ${describir(r)}.`);
}

/** Cuerpo de un evento temporal para medir la creación de Reservas. */
export function eventoTemporal(i: number, fecha: string) {
  return {
    titulo: `Prueba de humo ${i + 1}`,
    descripcion: 'Evento temporal de la Prueba_Humo de Pásate. Se elimina al restablecer los datos demo.',
    facilitador: { nombre: 'Facilitador Ficticio', resena: 'Persona ficticia de la Prueba_Humo.' },
    fecha,
    horaInicio: '10:00',
    horaFin: '11:00',
    modalidad: 'VIRTUAL',
    enlaceAcceso: 'https://example.com/pasate-humo',
    instrucciones: 'Evento temporal de la Prueba_Humo.',
    aforo: 1,
    politica: 'PUBLICO_GENERAL',
    invitadas: [],
    cupoExterno: 1,
  };
}

export async function ejecutarHumo(deps: DependenciasHumo): Promise<ResultadoHumo> {
  const log = deps.log ?? console.log;
  const medir = deps.medir ?? (() => performance.now());
  const ahora = deps.ahora ?? (() => new Date());
  const n = deps.solicitudesP95 ?? SOLICITUDES_P95;
  const base = deps.salidas.apiUrl.replace(/\/+$/, '');

  async function pedir(ruta: string, o: { token?: string; metodo?: string; cuerpo?: unknown } = {}): Promise<Respuesta & { ms: number }> {
    const metodo = o.metodo ?? (o.cuerpo === undefined ? 'GET' : 'POST');
    const headers: Record<string, string> = {};
    if (o.token) headers.Authorization = `Bearer ${o.token}`;
    if (o.cuerpo !== undefined) headers['Content-Type'] = 'application/json';
    if (metodo === 'POST' || metodo === 'PUT') headers.Origin = deps.salidas.webUrl;
    const inicio = medir();
    const r = await deps.fetch(`${base}${ruta}`, {
      method: metodo,
      headers,
      ...(o.cuerpo !== undefined ? { body: JSON.stringify(o.cuerpo) } : {}),
    });
    const texto = await r.text();
    const ms = medir() - inicio;
    let cuerpo: Record<string, any> = {};
    try {
      cuerpo = texto === '' ? {} : (JSON.parse(texto) as Record<string, any>);
    } catch {
      throw new FalloPaso(`${metodo} ${ruta} devolvió ${r.status} con un cuerpo que no es JSON.`);
    }
    return { estado: r.status, cuerpo, ms };
  }

  let pasoActual = '';
  async function paso<T>(nombre: string, fn: () => Promise<T>): Promise<T> {
    pasoActual = nombre;
    const inicio = medir();
    const valor = await fn();
    log(`OK     ${nombre} (${Math.round(medir() - inicio)} ms)`);
    return valor;
  }

  // Antes del primer paso: con una contraseña que Cognito no acepta, el reset del `finally`
  // fallaría después de haber creado eventos y reservas. Se termina sin tocar nada.
  try {
    validarContrasenaDemo(deps.contrasena);
  } catch (e) {
    const mensaje = e instanceof Error ? e.message : String(e);
    log(`FALLO  ${PASO_CONTRASENA}: ${mensaje}`);
    return { ok: false, pasoFallido: PASO_CONTRASENA, mensaje };
  }

  const resultado: ResultadoHumo = { ok: true };
  try {
    await paso('salud', async () => exigirEstado(await pedir('/salud'), 200, 'GET /salud'));

    const tokenEst = await paso('sesión estudiante', () => deps.iniciarSesion(CORREO_ESTUDIANTE, deps.contrasena));
    const tokenOrg = await paso('sesión organizadora', () => deps.iniciarSesion(CORREO_ORGANIZADORA, deps.contrasena));

    await paso('perfil estudiante', async () => {
      const r = await pedir('/yo', { token: tokenEst });
      exigirEstado(r, 200, 'GET /yo');
      exigir(r.cuerpo.rol === 'ESTUDIANTE' && r.cuerpo.universidad === 'UG', 'GET /yo de la estudiante no devolvió Rol ESTUDIANTE de UG.');
    });
    await paso('perfil organizadora', async () => {
      const r = await pedir('/yo', { token: tokenOrg });
      exigirEstado(r, 200, 'GET /yo');
      exigir(
        r.cuerpo.rol === 'ORGANIZADOR' && r.cuerpo.universidad === 'ESPOL' && r.cuerpo.clubId === ID_CLUB.ESPOL,
        'GET /yo de la organizadora no devolvió Rol ORGANIZADOR de ESPOL con su club.',
      );
    });

    const panel = `/club/eventos/${EVENTO_RESERVA}/reservas`;
    const antes = await paso('conteos iniciales', async () => {
      const r = await pedir(panel, { token: tokenOrg });
      exigirEstado(r, 200, `GET ${panel}`);
      return r.cuerpo.conteos as ConteosEvento;
    });

    await paso('reserva', async () => {
      const r = await pedir(`/eventos/${EVENTO_RESERVA}/reservas`, { token: tokenEst, cuerpo: {} });
      exigirEstado(r, 201, `POST /eventos/${EVENTO_RESERVA}/reservas`);
      exigir(r.cuerpo.reserva?.tipo === 'EXTERNA', 'La reserva de la estudiante UG no es EXTERNA.');
    });

    await paso('conteos del panel', async () => {
      const r = await pedir(panel, { token: tokenOrg });
      exigirEstado(r, 200, `GET ${panel}`);
      const c = r.cuerpo.conteos as ConteosEvento;
      exigir(c.ofrecidos === antes.ofrecidos, 'Los Cupos_Externos_Ofrecidos cambiaron con la reserva.');
      exigir(c.reservasExternas === antes.reservasExternas + 1, `Reservas_Externas: se esperaba ${antes.reservasExternas + 1} y hay ${c.reservasExternas}.`);
      exigir(c.porUniversidad.UG.reservas === antes.porUniversidad.UG.reservas + 1, 'El desglose de UG no refleja la reserva.');
      exigir(c.internas.reservas === antes.internas.reservas, 'La reserva externa cambió las Reservas_Internas.');
      const reservas = (r.cuerpo.reservas ?? []) as Array<Record<string, any>>;
      exigir(
        reservas.some((x) => x.tipo === 'EXTERNA' && x.estudiante?.nombre === 'Lucía' && x.estudiante?.universidad === 'UG'),
        'La lista de reservas del panel no incluye a la estudiante.',
      );
    });

    const fecha = partesLocales(new Date(ahora().getTime() + 30 * 24 * 60 * 60 * 1000)).fecha;
    const temporales = await paso('eventos para medir', async () => {
      const ids: string[] = [];
      for (let i = 0; i <= n; i++) {
        const r = await pedir('/eventos', { token: tokenOrg, cuerpo: eventoTemporal(i, fecha) });
        exigirEstado(r, 201, `POST /eventos (temporal ${i + 1})`);
        ids.push(String(r.cuerpo.evento?.id));
      }
      return ids;
    });

    const p95 = await paso('p95 de reserva', async () => {
      const [calentamiento, ...medidos] = temporales;
      exigirEstado(await pedir(`/eventos/${calentamiento}/reservas`, { token: tokenEst, cuerpo: {} }), 201, 'reserva de calentamiento');
      const tiempos: number[] = [];
      for (const id of medidos) {
        const r = await pedir(`/eventos/${id}/reservas`, { token: tokenEst, cuerpo: {} });
        exigirEstado(r, 201, 'reserva medida');
        tiempos.push(r.ms);
      }
      const valor = percentil(tiempos, 0.95);
      log(`       p95 = ${Math.round(valor)} ms en ${tiempos.length} reservas (mín ${Math.round(Math.min(...tiempos))}, máx ${Math.round(Math.max(...tiempos))}).`);
      exigir(valor < UMBRAL_P95_MS, `El p95 de creación de Reserva es ${Math.round(valor)} ms; debe ser menor a ${UMBRAL_P95_MS} ms.`);
      return valor;
    });
    resultado.p95Ms = p95;
  } catch (e) {
    resultado.ok = false;
    resultado.pasoFallido = pasoActual;
    resultado.mensaje = e instanceof Error ? e.message : String(e);
    log(`FALLO  ${pasoActual}: ${resultado.mensaje}`);
  } finally {
    try {
      await paso('restablecer datos demo', deps.restablecer);
    } catch (e) {
      const mensaje = e instanceof Error ? e.message : String(e);
      log(`FALLO  restablecer datos demo: ${mensaje}`);
      if (resultado.ok) {
        resultado.ok = false;
        resultado.pasoFallido = 'restablecer datos demo';
        resultado.mensaje = mensaje;
      }
    }
  }
  return resultado;
}
