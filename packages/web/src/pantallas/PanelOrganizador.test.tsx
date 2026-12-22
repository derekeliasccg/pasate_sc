// Pruebas del Panel_Organizador: Mis eventos (/org/eventos) y reservas de un evento
// (/org/eventos/:id) con marca de Asistencia y conteos (Req. 11.1, 11.2, 12.1–12.3, 12.8, 12.9).
import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import type {
  ConteosApi,
  CuentaApi,
  EventoClubApi,
  EventoClubConConteosApi,
  MisEventosClubApi,
  ReservaDeEventoApi,
  ReservasDeEventoApi,
} from '../api/tipos';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { fechaYHoras } from '../formato';
import { crearFetchFalso, ESTUDIANTE_UG, ORGANIZADOR_ESPOL, renderizarApp, respuestaJson, ubicacionActual } from '../prueba/apoyo';

function conteos(cambios: Partial<ConteosApi> = {}): ConteosApi {
  return {
    ofrecidos: 7,
    reservasExternas: 3,
    asistenciasExternas: 1,
    porUniversidad: {
      ESPOL: { reservas: 0, asistencias: 0 },
      UG: { reservas: 2, asistencias: 1 },
      UCSG: { reservas: 1, asistencias: 0 },
    },
    internas: { reservas: 6, asistencias: 5 },
    ...cambios,
  };
}

const EVENTO_CLUB: EventoClubApi = {
  id: 'evt-1',
  titulo: 'Taller de robótica básica',
  inicio: '2030-01-10T15:00:00.000Z',
  fin: '2030-01-10T17:00:00.000Z',
  modalidad: 'PRESENCIAL',
  politica: 'PUBLICO_GENERAL',
  universidadAnfitriona: 'ESPOL',
  aforo: 20,
  cupoExterno: 7,
  cupoInterno: 13,
  disponibles: { internos: 7, externos: 4 },
  esDemo: true,
};

const EVENTO_PASADO: EventoClubConConteosApi = {
  ...EVENTO_CLUB,
  id: 'evt-0',
  titulo: 'Charla de bienvenida',
  inicio: '2020-03-02T14:00:00.000Z',
  fin: '2020-03-02T15:00:00.000Z',
  conteos: conteos({ ofrecidos: 2, reservasExternas: 2, asistenciasExternas: 2 }),
};

const MIS_EVENTOS: MisEventosClubApi = {
  proximos: [{ ...EVENTO_CLUB, conteos: conteos() }],
  pasados: [EVENTO_PASADO],
  resumen: conteos({
    ofrecidos: 9,
    reservasExternas: 5,
    asistenciasExternas: 3,
    porUniversidad: { ESPOL: { reservas: 0, asistencias: 0 }, UG: { reservas: 4, asistencias: 3 }, UCSG: { reservas: 1, asistencias: 0 } },
    internas: { reservas: 8, asistencias: 6 },
  }),
};

const RESERVA_UG: ReservaDeEventoApi = {
  reservaId: 'demo-est-ug-1',
  estudiante: { nombre: 'Lucía', apellido: 'Prueba', universidad: 'UG', carrera: 'Ingeniería' },
  tipo: 'EXTERNA',
  creadaEn: '2029-12-01T15:00:00.000Z',
  asistencia: null,
};

const RESERVA_ESPOL: ReservaDeEventoApi = {
  reservaId: 'demo-est-espol-1',
  estudiante: { nombre: 'Tomás', apellido: 'Ficticio', universidad: 'ESPOL', carrera: 'Computación' },
  tipo: 'INTERNA',
  creadaEn: '2029-12-01T16:00:00.000Z',
  asistencia: null,
};

const reservasDeEvento = (cambios: Partial<ReservasDeEventoApi> = {}): ReservasDeEventoApi => ({
  evento: EVENTO_CLUB,
  conteos: conteos(),
  reservas: [RESERVA_UG, RESERVA_ESPOL],
  ...cambios,
});

const RUTA_RESERVAS = '/api/club/eventos/evt-1/reservas';
const rutaAsistencia = (reservaId: string) => `${RUTA_RESERVAS}/${reservaId}/asistencia`;
const MARCA = '2030-01-10T15:30:00.000Z';

/** Devuelve las respuestas en orden; la última se repite. */
function enSecuencia(...respuestas: (() => Response | Promise<Response>)[]) {
  let i = 0;
  return () => {
    const r = respuestas[Math.min(i, respuestas.length - 1)];
    i++;
    if (!r) throw new Error('Sin respuestas');
    return r();
  };
}

/** Respuesta que la prueba libera cuando quiere. */
function respuestaDiferida() {
  let liberar: (r: Response) => void = () => {};
  const promesa = new Promise<Response>((resolve) => {
    liberar = resolve;
  });
  return { promesa, liberar };
}

/** Valor de una cifra rotulada (p. ej. "Reservas externas") dentro de un contenedor. */
function valorCifra(contenedor: HTMLElement, rotulo: string): string | null | undefined {
  return within(contenedor).getByText(rotulo).closest('li')?.querySelector('.cifra-valor')?.textContent;
}

/** Celdas de la fila cuyo encabezado de fila es `encabezado`. */
function celdasDeFila(tabla: HTMLElement, encabezado: string): string[] {
  const fila = within(tabla).getByRole('rowheader', { name: encabezado }).closest('tr');
  if (!fila) throw new Error(`Sin fila ${encabezado}`);
  return within(fila)
    .getAllByRole('cell')
    .map((c) => c.textContent ?? '');
}

const llamadasA = (fetch: ReturnType<typeof crearFetchFalso>, metodo: string, url: string) =>
  fetch.llamadas.filter((l) => l.metodo === metodo && l.url === url);

function fetchOrganizador(extra: Parameters<typeof crearFetchFalso>[0], cuenta: CuentaApi = ORGANIZADOR_ESPOL) {
  return crearFetchFalso({ 'GET /api/yo': () => respuestaJson(200, cuenta), ...extra });
}

describe('Mis eventos (/org/eventos)', () => {
  it('R11.1 lista los eventos del club separados en próximos y pasados, con fecha en Guayaquil y enlace al panel', async () => {
    const fetch = fetchOrganizador({ 'GET /api/club/eventos': () => respuestaJson(200, MIS_EVENTOS) });

    renderizarApp('/org/eventos', { fetch, token: 'tok' });

    const proximos = await screen.findByRole('region', { name: 'Próximos' });
    const pasados = screen.getByRole('region', { name: 'Pasados' });
    const enlaceProximo = within(proximos).getByRole('link', { name: 'Taller de robótica básica' });
    expect(enlaceProximo.getAttribute('href')).toBe('/org/eventos/evt-1');
    expect(within(proximos).getByText(new RegExp(fechaYHoras(EVENTO_CLUB.inicio, EVENTO_CLUB.fin)))).toBeTruthy();
    expect(within(proximos).queryByText('Charla de bienvenida')).toBeNull();
    expect(within(pasados).getByRole('link', { name: 'Charla de bienvenida' }).getAttribute('href')).toBe('/org/eventos/evt-0');
    expect(within(pasados).queryByText('Taller de robótica básica')).toBeNull();
    expect(within(proximos).getByText(/Externos: 3 reservas y 1 asistencias de 7 cupos ofrecidos/)).toBeTruthy();
  });

  it('R12.8 el resumen del club muestra los totales externos, el desglose por universidad y las internas aparte', async () => {
    const fetch = fetchOrganizador({ 'GET /api/club/eventos': () => respuestaJson(200, MIS_EVENTOS) });

    renderizarApp('/org/eventos', { fetch, token: 'tok' });

    const resumen = await screen.findByRole('region', { name: 'Resumen del club' });
    expect(valorCifra(resumen, 'Cupos externos ofrecidos')).toBe('9');
    expect(valorCifra(resumen, 'Reservas externas')).toBe('5');
    expect(valorCifra(resumen, 'Asistencias externas')).toBe('3');
    const desglose = within(resumen).getByRole('table', { name: /Desglose por universidad/ });
    expect(celdasDeFila(desglose, 'UG')).toEqual(['4', '3']);
    expect(celdasDeFila(desglose, 'UCSG')).toEqual(['1', '0']);
    const internos = within(resumen).getByRole('region', { name: 'Estudiantes de tu universidad (internos)' });
    expect(valorCifra(internos, 'Reservas internas')).toBe('8');
    expect(valorCifra(internos, 'Asistencias internas')).toBe('6');
  });

  it('R14.4 R12.8 sin eventos muestra el resumen en cero y "Aún no has publicado eventos" con enlace a Publicar evento', async () => {
    const cero = { reservas: 0, asistencias: 0 };
    const vacio: MisEventosClubApi = {
      proximos: [],
      pasados: [],
      resumen: { ofrecidos: 0, reservasExternas: 0, asistenciasExternas: 0, porUniversidad: { ESPOL: cero, UG: cero, UCSG: cero }, internas: cero },
    };
    const fetch = fetchOrganizador({ 'GET /api/club/eventos': () => respuestaJson(200, vacio) });

    renderizarApp('/org/eventos', { fetch, token: 'tok' });

    expect(await screen.findByText('Aún no has publicado eventos')).toBeTruthy();
    const main = screen.getByRole('main');
    expect(within(main).getByRole('link', { name: 'Publicar evento' }).getAttribute('href')).toBe('/org/eventos/nuevo');
    const resumen = within(main).getByRole('region', { name: 'Resumen del club' });
    expect(valorCifra(resumen, 'Cupos externos ofrecidos')).toBe('0');
    expect(valorCifra(resumen, 'Reservas externas')).toBe('0');
    expect(valorCifra(resumen, 'Asistencias externas')).toBe('0');
    // Filas de las universidades visitantes (la anfitriona del club es ESPOL).
    const desglose = within(resumen).getByRole('table', { name: /Desglose por universidad/ });
    expect(celdasDeFila(desglose, 'UG')).toEqual(['0', '0']);
    expect(celdasDeFila(desglose, 'UCSG')).toEqual(['0', '0']);
    expect(within(main).queryByRole('region', { name: 'Próximos' })).toBeNull();
  });

  it('R14.5 si la API falla muestra el error y Reintentar vuelve a pedir los eventos', async () => {
    const fetch = fetchOrganizador({
      'GET /api/club/eventos': enSecuencia(
        () => respuestaJson(500, { codigo: 'ERROR_INTERNO', mensaje: 'Ocurrió un error interno.', idSolicitud: 'id-500' }),
        () => respuestaJson(200, MIS_EVENTOS),
      ),
    });

    renderizarApp('/org/eventos', { fetch, token: 'tok' });

    expect((await screen.findByRole('alert')).textContent).toContain('Ocurrió un error interno.');
    await userEvent.click(screen.getByRole('button', { name: 'Reintentar' }));
    expect(await screen.findByRole('region', { name: 'Próximos' })).toBeTruthy();
    expect(llamadasA(fetch, 'GET', '/api/club/eventos')).toHaveLength(2);
  });

  it.each(['/org/eventos', '/org/eventos/evt-1'])('R11.4 un Estudiante que abre %s ve acceso no permitido sin pedir datos del club', async (ruta) => {
    const fetch = fetchOrganizador(
      {
        'GET /api/club/eventos': () => respuestaJson(200, MIS_EVENTOS),
        [`GET ${RUTA_RESERVAS}`]: () => respuestaJson(200, reservasDeEvento()),
      },
      ESTUDIANTE_UG,
    );

    renderizarApp(ruta, { fetch, token: 'tok' });

    expect(await screen.findByRole('heading', { name: 'Acceso no permitido' })).toBeTruthy();
    expect(fetch.llamadas.filter((l) => l.url.startsWith('/api/club'))).toHaveLength(0);
  });
});

describe('Reservas y conteos de un evento (/org/eventos/:id)', () => {
  it('R12.1 muestra por separado los cupos externos ofrecidos, las reservas y las asistencias externas, cada uno con su definición', async () => {
    const fetch = fetchOrganizador({ [`GET ${RUTA_RESERVAS}`]: () => respuestaJson(200, reservasDeEvento()) });

    renderizarApp('/org/eventos/evt-1', { fetch, token: 'tok' });

    const panel = await screen.findByRole('region', { name: 'Conteos del evento' });
    const externos = within(panel).getByRole('region', { name: 'Estudiantes de otras universidades (externos)' });
    expect(valorCifra(externos, 'Cupos externos ofrecidos')).toBe('7');
    expect(valorCifra(externos, 'Reservas externas')).toBe('3');
    expect(valorCifra(externos, 'Asistencias externas')).toBe('1');
    expect(within(externos).getByText('Cupos habilitados para estudiantes de otras universidades.')).toBeTruthy();
    expect(within(externos).getByText('Estudiantes de otras universidades que reservaron.')).toBeTruthy();
    expect(within(externos).getByText('Estudiantes de otras universidades que asistieron.')).toBeTruthy();
  });

  it('R12.2 el desglose por universidad del estudiante muestra reservas y asistencias externas y su total', async () => {
    const fetch = fetchOrganizador({ [`GET ${RUTA_RESERVAS}`]: () => respuestaJson(200, reservasDeEvento()) });

    renderizarApp('/org/eventos/evt-1', { fetch, token: 'tok' });

    const tabla = await screen.findByRole('table', { name: 'Desglose por universidad del estudiante (solo externos)' });
    const columnas = within(tabla)
      .getAllByRole('columnheader')
      .map((c) => c.textContent);
    expect(columnas).toEqual(['Universidad', 'Reservas', 'Asistencias']);
    expect(celdasDeFila(tabla, 'UG')).toEqual(['2', '1']);
    expect(celdasDeFila(tabla, 'UCSG')).toEqual(['1', '0']);
    expect(celdasDeFila(tabla, 'Total externos')).toEqual(['3', '1']);
    // La anfitriona no tiene reservas externas en sus propios eventos.
    expect(within(tabla).queryByRole('rowheader', { name: 'ESPOL' })).toBeNull();
  });

  it('R12.3 las internas van en un bloque aparte, rotulado como interno, y no se suman a los externos', async () => {
    const fetch = fetchOrganizador({ [`GET ${RUTA_RESERVAS}`]: () => respuestaJson(200, reservasDeEvento()) });

    renderizarApp('/org/eventos/evt-1', { fetch, token: 'tok' });

    const panel = await screen.findByRole('region', { name: 'Conteos del evento' });
    const internos = within(panel).getByRole('region', { name: 'Estudiantes de tu universidad (internos)' });
    const externos = within(panel).getByRole('region', { name: 'Estudiantes de otras universidades (externos)' });
    expect(internos.contains(externos) || externos.contains(internos)).toBe(false);
    expect(valorCifra(internos, 'Reservas internas')).toBe('6');
    expect(valorCifra(internos, 'Asistencias internas')).toBe('5');
    // 3 externas + 6 internas: el total externo sigue en 3.
    expect(valorCifra(externos, 'Reservas externas')).toBe('3');
    expect(valorCifra(externos, 'Asistencias externas')).toBe('1');
    expect(within(externos).queryByText('Reservas internas')).toBeNull();
  });

  it('R11.2 la tabla muestra nombre, universidad, carrera, tipo y asistencia de cada reserva, sin correos', async () => {
    // Aunque la respuesta trajera campos de más, la web solo muestra los de la proyección mínima.
    const conCorreo = { ...RESERVA_UG, estudiante: { ...RESERVA_UG.estudiante, correo: 'est1@ug.demo.test' } };
    const asistida: ReservaDeEventoApi = { ...RESERVA_ESPOL, asistencia: MARCA };
    const fetch = fetchOrganizador({
      [`GET ${RUTA_RESERVAS}`]: () => respuestaJson(200, reservasDeEvento({ reservas: [conCorreo as ReservaDeEventoApi, asistida] })),
    });

    renderizarApp('/org/eventos/evt-1', { fetch, token: 'tok' });

    const tabla = await screen.findByRole('table', { name: 'Reservas del evento (2)' });
    const columnas = within(tabla)
      .getAllByRole('columnheader')
      .map((c) => c.textContent);
    expect(columnas).toEqual(['Estudiante', 'Universidad', 'Carrera', 'Tipo', 'Asistencia']);
    const [universidadUg, carreraUg, tipoUg, asistenciaUg] = celdasDeFila(tabla, 'Lucía Prueba');
    expect([universidadUg, carreraUg, tipoUg]).toEqual(['UG', 'Ingeniería', 'Externa']);
    expect(asistenciaUg).toContain('Marcar asistencia');
    const [universidadEspol, carreraEspol, tipoEspol, asistenciaEspol] = celdasDeFila(tabla, 'Tomás Ficticio');
    expect([universidadEspol, carreraEspol, tipoEspol]).toEqual(['ESPOL', 'Computación', 'Interna']);
    expect(asistenciaEspol).toContain('Asistió');
    expect(document.body.textContent).not.toContain('@');
    expect(screen.queryByRole('button', { name: /Tomás Ficticio/ })).toBeNull();
  });

  it('R15.1 con apellido y carrera largos, el nombre y su botón van en el mismo bloque, con etiquetas y sin ancho mínimo mayor a 360 px', async () => {
    const larga: ReservaDeEventoApi = {
      ...RESERVA_UG,
      estudiante: {
        nombre: 'Lucía',
        apellido: 'Villavicencio-Montenegro de la Torre Santistevan',
        universidad: 'UG',
        carrera: 'Ingeniería en Telecomunicaciones y Sistemas Electrónicos Industriales Avanzados',
      },
    };
    const nombre = 'Lucía Villavicencio-Montenegro de la Torre Santistevan';
    const fetch = fetchOrganizador({
      [`GET ${RUTA_RESERVAS}`]: () => respuestaJson(200, reservasDeEvento({ reservas: [larga, RESERVA_ESPOL] })),
    });

    renderizarApp('/org/eventos/evt-1', { fetch, token: 'tok' });

    const tabla = await screen.findByRole('table', { name: 'Reservas del evento (2)' });
    const fila = within(tabla).getByRole('rowheader', { name: nombre }).closest('tr');
    if (!fila) throw new Error('Sin fila');
    // Un solo botón por reserva en el DOM, dentro del mismo bloque que el nombre.
    expect(within(fila).getAllByRole('button')).toHaveLength(1);
    expect(within(fila).getByRole('button', { name: `Marcar asistencia de ${nombre}` })).toBeTruthy();
    expect(screen.getAllByRole('button', { name: /Marcar asistencia de/ })).toHaveLength(2);
    expect([...fila.querySelectorAll('[data-label]')].map((c) => c.getAttribute('data-label'))).toEqual([
      'Estudiante',
      'Universidad',
      'Carrera',
      'Tipo',
      'Asistencia',
    ]);
    // Sin contenedor de desplazamiento horizontal alrededor de la lista.
    expect(tabla.closest('.tabla-desplazable')).toBeNull();

    // Reglas CSS de la lista de reservas (jsdom no aplica estilos: se revisa la hoja).
    // Se lee del disco: con el manejo de CSS de Vitest, `?raw` devuelve una cadena vacía.
    // Ruta como texto: en jsdom `URL` no es la de Node y `readFileSync` no la acepta.
    const estilos = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', 'estilos', 'organizador.css'), 'utf8');
    const sinComentarios = estilos.replace(/\/\*[\s\S]*?\*\//g, '');
    const reglas = [...sinComentarios.matchAll(/([^{}]+)\{([^{}]*)\}/g)]
      .map(([, selector = '', cuerpo = '']) => ({ selector: selector.trim(), cuerpo }))
      .filter((r) => r.selector.includes('tabla-reservas'));
    expect(reglas.length).toBeGreaterThan(0);
    for (const r of reglas) {
      for (const [, px] of r.cuerpo.matchAll(/min-width\s*:\s*(\d+)px/g)) expect(Number(px), r.selector).toBeLessThanOrEqual(360);
    }
    expect(reglas.some((r) => /overflow-wrap\s*:\s*anywhere/.test(r.cuerpo))).toBe(true);
    const estrecha = /@media \(max-width: 600px\) \{[\s\S]*?\.tabla-reservas tbody tr \{([^}]*)\}/.exec(sinComentarios);
    expect(estrecha?.[1]).toMatch(/display:\s*flex/);
  });

  it('R12.9 marcar asistencia actualiza la fila y los conteos sin recargar la página', async () => {
    const fetch = fetchOrganizador({
      [`GET ${RUTA_RESERVAS}`]: enSecuencia(
        () => respuestaJson(200, reservasDeEvento()),
        () =>
          respuestaJson(
            200,
            reservasDeEvento({
              conteos: conteos({
                asistenciasExternas: 2,
                porUniversidad: { ESPOL: { reservas: 0, asistencias: 0 }, UG: { reservas: 2, asistencias: 2 }, UCSG: { reservas: 1, asistencias: 0 } },
              }),
              reservas: [{ ...RESERVA_UG, asistencia: MARCA }, RESERVA_ESPOL],
            }),
          ),
      ),
      [`PUT ${rutaAsistencia('demo-est-ug-1')}`]: () => respuestaJson(200, { cambiado: true, asistencia: MARCA }),
    });

    renderizarApp('/org/eventos/evt-1', { fetch, token: 'tok' });
    await userEvent.click(await screen.findByRole('button', { name: 'Marcar asistencia de Lucía Prueba' }));

    const panel = screen.getByRole('region', { name: 'Conteos del evento' });
    await waitFor(() => expect(valorCifra(panel, 'Asistencias externas')).toBe('2'));
    const desglose = within(panel).getByRole('table', { name: /Desglose/ });
    expect(celdasDeFila(desglose, 'UG')).toEqual(['2', '2']);
    const tabla = screen.getByRole('table', { name: /Reservas del evento/ });
    const asistencia = celdasDeFila(tabla, 'Lucía Prueba')[3];
    expect(asistencia).toContain('Asistió');
    expect(asistencia).toContain('Asistencia registrada.');
    expect(screen.queryByText(/Pendiente de actualizar/)).toBeNull();
    const [put] = llamadasA(fetch, 'PUT', rutaAsistencia('demo-est-ug-1'));
    expect(put?.init?.body).toBeUndefined();
    expect(llamadasA(fetch, 'GET', RUTA_RESERVAS)).toHaveLength(2);
    expect(ubicacionActual()).toBe('/org/eventos/evt-1');
  });

  it('R11.6 un doble clic en "Marcar asistencia" envía un solo PUT', async () => {
    const diferida = respuestaDiferida();
    const fetch = fetchOrganizador({
      [`GET ${RUTA_RESERVAS}`]: () => respuestaJson(200, reservasDeEvento()),
      [`PUT ${rutaAsistencia('demo-est-ug-1')}`]: () => diferida.promesa,
    });

    renderizarApp('/org/eventos/evt-1', { fetch, token: 'tok' });
    await userEvent.dblClick(await screen.findByRole('button', { name: 'Marcar asistencia de Lucía Prueba' }));

    const boton = screen.getByRole('button', { name: /Lucía Prueba/ });
    expect((boton as HTMLButtonElement).disabled).toBe(true);
    expect(boton.textContent).toContain('Marcando…');
    expect(llamadasA(fetch, 'PUT', rutaAsistencia('demo-est-ug-1'))).toHaveLength(1);
    await act(async () => diferida.liberar(respuestaJson(200, { cambiado: true, asistencia: MARCA })));
    expect(await screen.findByText('Asistencia registrada.')).toBeTruthy();
    expect(llamadasA(fetch, 'PUT', rutaAsistencia('demo-est-ug-1'))).toHaveLength(1);
  });

  it('R11.6 si la API responde cambiado: false, la fila indica "Ya estaba registrada"', async () => {
    // Otra marca ya la había registrado: la relectura (consistente) la trae con su Asistencia.
    const fetch = fetchOrganizador({
      [`GET ${RUTA_RESERVAS}`]: enSecuencia(
        () => respuestaJson(200, reservasDeEvento()),
        () => respuestaJson(200, reservasDeEvento({ reservas: [{ ...RESERVA_UG, asistencia: MARCA }, RESERVA_ESPOL] })),
      ),
      [`PUT ${rutaAsistencia('demo-est-ug-1')}`]: () => respuestaJson(200, { cambiado: false, asistencia: MARCA }),
    });

    renderizarApp('/org/eventos/evt-1', { fetch, token: 'tok' });
    await userEvent.click(await screen.findByRole('button', { name: 'Marcar asistencia de Lucía Prueba' }));

    expect(await screen.findByText('Ya estaba registrada.')).toBeTruthy();
    const tabla = screen.getByRole('table', { name: /Reservas del evento/ });
    expect(celdasDeFila(tabla, 'Lucía Prueba')[3]).toContain('Asistió');
  });

  it('R12.9 si la relectura falla, la tabla y los conteos anteriores siguen visibles como pendientes, con Reintentar', async () => {
    const actualizados = reservasDeEvento({
      conteos: conteos({ asistenciasExternas: 2 }),
      reservas: [{ ...RESERVA_UG, asistencia: MARCA }, RESERVA_ESPOL],
    });
    const fetch = fetchOrganizador({
      [`GET ${RUTA_RESERVAS}`]: enSecuencia(
        () => respuestaJson(200, reservasDeEvento()),
        () => respuestaJson(503, { codigo: 'CONFLICTO_TEMPORAL', mensaje: 'Intenta de nuevo en unos segundos.', idSolicitud: 'id-503' }),
        () => respuestaJson(200, actualizados),
      ),
      [`PUT ${rutaAsistencia('demo-est-ug-1')}`]: () => respuestaJson(200, { cambiado: true, asistencia: MARCA }),
    });

    renderizarApp('/org/eventos/evt-1', { fetch, token: 'tok' });
    await userEvent.click(await screen.findByRole('button', { name: 'Marcar asistencia de Lucía Prueba' }));

    const alerta = await screen.findByRole('alert');
    expect(alerta.textContent).toContain('No pudimos actualizar las reservas y los conteos');
    const panel = screen.getByRole('region', { name: 'Conteos del evento' });
    expect(within(panel).getByText(/Pendiente de actualizar/)).toBeTruthy();
    expect(valorCifra(panel, 'Asistencias externas')).toBe('1');
    const tabla = screen.getByRole('table', { name: /Reservas del evento/ });
    expect(celdasDeFila(tabla, 'Lucía Prueba')[3]).toContain('Asistió');
    expect(celdasDeFila(tabla, 'Tomás Ficticio')[3]).toContain('Marcar asistencia');

    await userEvent.click(within(alerta).getByRole('button', { name: 'Reintentar' }));

    await waitFor(() => expect(valorCifra(panel, 'Asistencias externas')).toBe('2'));
    expect(screen.queryByText(/Pendiente de actualizar/)).toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();
    expect(llamadasA(fetch, 'PUT', rutaAsistencia('demo-est-ug-1'))).toHaveLength(1);
  });

  it('R12.9 con dos marcas seguidas solo se aplica la última lectura, aunque la anterior llegue después', async () => {
    const lecturaTardia = respuestaDiferida();
    const tras2 = reservasDeEvento({
      conteos: conteos({ asistenciasExternas: 2, internas: { reservas: 6, asistencias: 5 } }),
      reservas: [
        { ...RESERVA_UG, asistencia: MARCA },
        { ...RESERVA_ESPOL, asistencia: MARCA },
      ],
    });
    const tras1 = reservasDeEvento({ conteos: conteos({ asistenciasExternas: 2 }), reservas: [{ ...RESERVA_UG, asistencia: MARCA }, RESERVA_ESPOL] });
    const fetch = fetchOrganizador({
      [`GET ${RUTA_RESERVAS}`]: enSecuencia(
        () => respuestaJson(200, reservasDeEvento()),
        () => lecturaTardia.promesa,
        () => respuestaJson(200, tras2),
      ),
      [`PUT ${rutaAsistencia('demo-est-ug-1')}`]: () => respuestaJson(200, { cambiado: true, asistencia: MARCA }),
      [`PUT ${rutaAsistencia('demo-est-espol-1')}`]: () => respuestaJson(200, { cambiado: true, asistencia: MARCA }),
    });

    renderizarApp('/org/eventos/evt-1', { fetch, token: 'tok' });
    await userEvent.click(await screen.findByRole('button', { name: 'Marcar asistencia de Lucía Prueba' }));
    await userEvent.click(screen.getByRole('button', { name: 'Marcar asistencia de Tomás Ficticio' }));
    const tabla = screen.getByRole('table', { name: /Reservas del evento/ });
    await waitFor(() => expect(llamadasA(fetch, 'GET', RUTA_RESERVAS)).toHaveLength(3));
    await waitFor(() => expect(screen.queryByText(/Pendiente de actualizar/)).toBeNull());

    // La lectura tras la primera marca llega tarde y no debe deshacer la segunda.
    await act(async () => lecturaTardia.liberar(respuestaJson(200, tras1)));

    expect(celdasDeFila(tabla, 'Tomás Ficticio')[3]).toContain('Asistió');
    expect(celdasDeFila(tabla, 'Lucía Prueba')[3]).toContain('Asistió');
  });

  it.each([
    [403, 'PROHIBIDO', 'Solo los organizadores del club anfitrión pueden ver y gestionar las reservas de este evento.'],
    [404, 'NO_ENCONTRADO', 'Este evento no existe.'],
  ])('R11.3 un %i al abrir las reservas muestra un mensaje claro y un enlace a Mis eventos', async (estado, codigo, texto) => {
    const fetch = fetchOrganizador({
      [`GET ${RUTA_RESERVAS}`]: () => respuestaJson(estado, { codigo, mensaje: 'Mensaje de la API.', idSolicitud: 'id-x' }),
    });

    renderizarApp('/org/eventos/evt-1', { fetch, token: 'tok' });

    expect((await screen.findByRole('alert')).textContent).toContain(texto);
    expect(screen.getByRole('link', { name: 'Volver a Mis eventos' }).getAttribute('href')).toBe('/org/eventos');
    expect(screen.queryByRole('table')).toBeNull();
  });

  it('R11.8 si la reserva ya no existe al marcar, la fila muestra el error y no cambia', async () => {
    const fetch = fetchOrganizador({
      [`GET ${RUTA_RESERVAS}`]: () => respuestaJson(200, reservasDeEvento()),
      [`PUT ${rutaAsistencia('demo-est-ug-1')}`]: () =>
        respuestaJson(404, { codigo: 'NO_ENCONTRADO', mensaje: 'La reserva no existe en este evento.', idSolicitud: 'id-404' }),
    });

    renderizarApp('/org/eventos/evt-1', { fetch, token: 'tok' });
    await userEvent.click(await screen.findByRole('button', { name: 'Marcar asistencia de Lucía Prueba' }));

    expect((await screen.findByRole('alert')).textContent).toBe('Esta reserva ya no existe en el evento.');
    expect(screen.getByRole('button', { name: 'Marcar asistencia de Lucía Prueba' })).toBeTruthy();
    expect(llamadasA(fetch, 'GET', RUTA_RESERVAS)).toHaveLength(1);
  });
});

describe('Sistema_Visual en el panel del organizador (tarea 12.2)', () => {
  it('R14.3 mientras llegan los eventos del club muestra esqueletos y lo anuncia una vez', async () => {
    const pendiente = respuestaDiferida();
    const fetch = fetchOrganizador({ 'GET /api/club/eventos': () => pendiente.promesa });

    renderizarApp('/org/eventos', { fetch, token: 'tok' });

    const aviso = await screen.findByText('Cargando los eventos de tu club…');
    expect(aviso.getAttribute('role')).toBe('status');
    expect(document.querySelectorAll('.tarjeta-esqueleto').length).toBeGreaterThan(0);

    await act(async () => pendiente.liberar(respuestaJson(200, MIS_EVENTOS)));
    expect(await screen.findByRole('region', { name: 'Próximos' })).toBeTruthy();
    expect(document.querySelectorAll('.tarjeta-esqueleto')).toHaveLength(0);
  });

  it('R12.1 los tres valores externos son tarjetas separadas, cada una con su acento, y no comparten bloque con los internos', async () => {
    const fetch = fetchOrganizador({ [`GET ${RUTA_RESERVAS}`]: () => respuestaJson(200, reservasDeEvento()) });

    renderizarApp('/org/eventos/evt-1', { fetch, token: 'tok' });

    const externos = await screen.findByRole('region', { name: 'Estudiantes de otras universidades (externos)' });
    const tarjetas = [...externos.querySelectorAll('li.cifra')];
    expect(tarjetas.map((t) => t.querySelector('.cifra-rotulo')?.textContent)).toEqual([
      'Cupos externos ofrecidos',
      'Reservas externas',
      'Asistencias externas',
    ]);
    expect(tarjetas.map((t) => [...t.classList].find((c) => c.startsWith('cifra-') && c !== 'cifra-rotulo' && c !== 'cifra-valor'))).toEqual([
      'cifra-ofrecidos',
      'cifra-reservas',
      'cifra-asistencias',
    ]);
    const interno = screen.getByRole('region', { name: 'Estudiantes de tu universidad (internos)' });
    expect(interno.className).toContain('ui-tarjeta-hundida');
  });

  it('R14.4 sin reservas en el evento muestra un estado vacío con la acción de ver la ficha', async () => {
    const fetch = fetchOrganizador({ [`GET ${RUTA_RESERVAS}`]: () => respuestaJson(200, reservasDeEvento({ reservas: [] })) });

    renderizarApp('/org/eventos/evt-1', { fetch, token: 'tok' });

    const vacio = await screen.findByRole('region', { name: 'Aún no hay reservas para este evento' });
    expect(within(vacio).getByRole('link', { name: 'Ver la ficha que ven los estudiantes' }).getAttribute('href')).toBe('/eventos/evt-1');
    expect(screen.queryByRole('table', { name: /Reservas del evento/ })).toBeNull();
  });

  it('R14.1 R14.2 en la tabla de reservas la universidad va en texto con su color y el tipo en una etiqueta', async () => {
    const fetch = fetchOrganizador({ [`GET ${RUTA_RESERVAS}`]: () => respuestaJson(200, reservasDeEvento()) });

    renderizarApp('/org/eventos/evt-1', { fetch, token: 'tok' });

    const tabla = await screen.findByRole('table', { name: /Reservas del evento/ });
    const fila = within(tabla).getByRole('rowheader', { name: 'Lucía Prueba' }).closest('tr') as HTMLElement;
    expect(within(fila).getByText('UG').className).toContain('ui-univ-ug');
    expect(within(fila).getByText('Externa').className).toContain('ui-etiqueta');
  });
});
