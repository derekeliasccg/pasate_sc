import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import type { CuentaApi, EventoApi, MiReservaApi } from './api/tipos';
import {
  crearFetchFalso,
  ESTUDIANTE_UG,
  EVENTO_PUBLICO,
  ORGANIZADOR_ESPOL,
  renderizarApp,
  respuestaJson,
  ubicacionActual,
} from './prueba/apoyo';

async function menuPrincipal(): Promise<string[]> {
  const nav = await screen.findByRole('navigation', { name: 'Principal' });
  return within(nav)
    .getAllByRole('link')
    .map((a) => a.textContent ?? '');
}

const fetchConCuenta = (cuenta: CuentaApi) =>
  crearFetchFalso({
    'GET /api/yo': () => respuestaJson(200, cuenta),
    'GET /api/eventos': () => respuestaJson(200, { eventos: [EVENTO_PUBLICO] }),
    [`GET /api/eventos/${EVENTO_PUBLICO.id}`]: () => respuestaJson(200, { evento: EVENTO_PUBLICO }),
  });

describe('Navegación por rol', () => {
  it('R1.7 un Estudiante ve Catálogo, Mis reservas y Mi perfil (Clubes e Indicadores quedan fuera de la entrega)', async () => {
    renderizarApp('/catalogo', { fetch: fetchConCuenta(ESTUDIANTE_UG), token: 'tok' });

    expect(await menuPrincipal()).toEqual(['Catálogo', 'Mis reservas', 'Mi perfil']);
  });

  it('R1.8 un Organizador ve Mis eventos, Publicar evento, Catálogo y Mi perfil (Mi club e Indicadores quedan fuera de la entrega)', async () => {
    renderizarApp('/catalogo', { fetch: fetchConCuenta(ORGANIZADOR_ESPOL), token: 'tok' });

    expect(await menuPrincipal()).toEqual(['Mis eventos', 'Publicar evento', 'Catálogo', 'Mi perfil']);
  });

  it('R1.9 la interfaz sale del Rol que devuelve GET /yo, no de un Rol guardado en el navegador', async () => {
    localStorage.setItem('rol', 'ESTUDIANTE');
    sessionStorage.setItem('rol', 'ESTUDIANTE');
    document.cookie = 'rol=ESTUDIANTE; Path=/';
    const fetch = fetchConCuenta(ORGANIZADOR_ESPOL);

    renderizarApp('/catalogo', { fetch, token: 'tok' });

    expect(await menuPrincipal()).toContain('Publicar evento');
    expect(await menuPrincipal()).not.toContain('Mis reservas');
    const yo = fetch.llamadas.find((l) => l.url === '/api/yo');
    expect((yo?.init?.headers as Record<string, string>).Authorization).toBe('Bearer tok');
    document.cookie = 'rol=; Path=/; Max-Age=0';
  });

  it('R1.10 un Estudiante que abre una pantalla de organizador ve un aviso de acceso no permitido', async () => {
    renderizarApp('/org/eventos/nuevo', { fetch: fetchConCuenta(ESTUDIANTE_UG), token: 'tok' });

    expect(await screen.findByRole('heading', { name: 'Acceso no permitido' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Publicar evento' })).toBeNull();
    // El aviso lleva a la pantalla de inicio de la interfaz del Estudiante.
    expect(screen.getByRole('link', { name: 'Ir al catálogo' }).getAttribute('href')).toBe('/catalogo');
  });

  it('R1.10 un Organizador que abre una pantalla de estudiante ve el aviso con enlace a Mis eventos', async () => {
    renderizarApp('/mis-reservas', { fetch: fetchConCuenta(ORGANIZADOR_ESPOL), token: 'tok' });

    expect(await screen.findByRole('heading', { name: 'Acceso no permitido' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Ir a Mis eventos' }).getAttribute('href')).toBe('/org/eventos');
  });

  it.each(['/clubes', '/indicadores', '/org/club'])('R1.7 R1.8 %s no existe en esta entrega: página no encontrada, sin "Próximamente"', async (ruta) => {
    renderizarApp(ruta, { fetch: fetchConCuenta(ORGANIZADOR_ESPOL), token: 'tok' });

    expect(await screen.findByRole('heading', { name: 'Página no encontrada' })).toBeTruthy();
    expect(screen.queryByText(/Próximamente/)).toBeNull();
  });

  it('R1.7 la cabecera muestra la marca, quién eres, tu universidad y Cerrar sesión', async () => {
    renderizarApp('/catalogo', { fetch: fetchConCuenta(ESTUDIANTE_UG), token: 'tok' });

    const cabecera = await screen.findByRole('banner');
    expect(within(cabecera).getByRole('img', { name: 'Pásate' })).toBeTruthy();
    expect(within(cabecera).getByText('Lucía')).toBeTruthy();
    expect(within(cabecera).getByText('UG')).toBeTruthy();
    expect(within(cabecera).getByRole('button', { name: 'Cerrar sesión' })).toBeTruthy();
  });

  it('R1.7 el destino activo del menú lleva aria-current, también en la ficha de un evento', async () => {
    renderizarApp(`/eventos/${EVENTO_PUBLICO.id}`, { fetch: fetchConCuenta(ESTUDIANTE_UG), token: 'tok' });

    const nav = await screen.findByRole('navigation', { name: 'Principal' });
    expect(within(nav).getByRole('link', { current: 'page' }).textContent).toBe('Catálogo');
  });
});

describe('Acceso sin sesión', () => {
  it.each(['/catalogo', `/eventos/${EVENTO_PUBLICO.id}`, '/org/eventos/nuevo', '/no-existe'])(
    'R7.1 sin Sesion, %s redirige a /ingresar sin pedir datos a la API',
    async (ruta) => {
      const fetch = fetchConCuenta(ESTUDIANTE_UG);

      renderizarApp(ruta, { fetch, token: null });

      expect(await screen.findByLabelText('Correo')).toBeTruthy();
      expect(screen.getByLabelText('Contraseña')).toBeTruthy();
      expect(screen.queryByRole('navigation', { name: 'Principal' })).toBeNull();
      expect(fetch.llamadas).toHaveLength(0);
    },
  );

  it('R1.11 un 401 de la API cierra la sesión y vuelve a /ingresar', async () => {
    const fetch = crearFetchFalso({
      'GET /api/yo': () => respuestaJson(200, ESTUDIANTE_UG),
      'GET /api/eventos': () => respuestaJson(401, { codigo: 'NO_AUTENTICADO', mensaje: 'Inicia sesión para continuar.', idSolicitud: 'id' }),
    });

    renderizarApp('/catalogo', { fetch, token: 'tok-vencido' });

    expect(await screen.findByLabelText('Correo')).toBeTruthy();
  });

  it('R1.7 tras iniciar sesión se abre el catálogo con el menú del Rol', async () => {
    const usuario = userEvent.setup();
    renderizarApp('/ingresar', { fetch: fetchConCuenta(ESTUDIANTE_UG), token: null });

    await usuario.type(await screen.findByLabelText('Correo'), 'est1@ug.demo.test');
    await usuario.type(screen.getByLabelText('Contraseña'), 'clave-de-prueba-1');
    await usuario.click(screen.getByRole('button', { name: 'Ingresar' }));

    expect(await screen.findByRole('heading', { name: 'Catálogo' })).toBeTruthy();
    expect(await menuPrincipal()).toContain('Mis reservas');
  });
});

describe('Catálogo y ficha', () => {
  it('R7.2 R7.3 el catálogo lista los eventos con universidad, nombre del club, facilitador, fecha en Guayaquil y modalidad', async () => {
    renderizarApp('/catalogo', { fetch: fetchConCuenta(ESTUDIANTE_UG), token: 'tok' });

    const enlace = await screen.findByRole('link', { name: EVENTO_PUBLICO.titulo });
    expect(enlace.getAttribute('href')).toBe(`/eventos/${EVENTO_PUBLICO.id}`);
    const tarjeta = enlace.closest('li') as HTMLElement;
    expect(within(tarjeta).getByText('Club de Robótica Ficticio')).toBeTruthy();
    expect(within(tarjeta).getByText('ESPOL')).toBeTruthy();
    expect(within(tarjeta).queryByText(/demo-club-espol-robotica/)).toBeNull();
    expect(within(tarjeta).getByText(/Ana Ficticia/)).toBeTruthy();
    // 15:00 UTC = 10:00 en Guayaquil (UTC-5).
    expect(within(tarjeta).getByText(/jue 10 ene 2030, 10:00 · Presencial/)).toBeTruthy();
    expect(within(tarjeta).getByText(/Cupos para ti/).textContent).toBe('Cupos para ti: 5 (externos)');
  });

  it('R7.5 la ficha muestra facilitador, horario, sede, instrucciones, política, aforo y cupos de la bolsa', async () => {
    renderizarApp(`/eventos/${EVENTO_PUBLICO.id}`, { fetch: fetchConCuenta(ESTUDIANTE_UG), token: 'tok' });

    expect(await screen.findByRole('heading', { name: /Taller de robótica básica/ })).toBeTruthy();
    expect(screen.getByText('Club de Robótica Ficticio')).toBeTruthy();
    expect(screen.getByText('ESPOL')).toBeTruthy();
    expect(screen.queryByText(/demo-club-espol-robotica/)).toBeNull();
    expect(screen.getByText('Ingeniera de demostración.')).toBeTruthy();
    expect(screen.getByText(/jue 10 ene 2030, 10:00 – 12:00/)).toBeTruthy();
    expect(screen.getByText('Campus Prosperina · Edificio 11, aula 201')).toBeTruthy();
    expect(screen.getByText(EVENTO_PUBLICO.instrucciones)).toBeTruthy();
    expect(screen.getByText('Abierto a estudiantes de cualquier universidad.')).toBeTruthy();
    expect(screen.getByText('20')).toBeTruthy();
    const cupos = screen.getByText('Cupos para ti');
    expect(cupos.nextElementSibling?.textContent).toBe('5 (externos)');
    expect(screen.queryByText(/Cupos para estudiantes de ESPOL/)).toBeNull();
    expect(screen.queryByText(/Cupos para otras universidades/)).toBeNull();
  });

  it('R7.5 el Organizador ve los cupos disponibles de ambas bolsas', async () => {
    const paraOrganizador = {
      ...EVENTO_PUBLICO,
      elegibilidad: { estado: 'NO_PUEDE_RESERVAR' as const, motivo: 'NO_ES_ESTUDIANTE' as const, texto: 'Solo los estudiantes pueden reservar.', disponibles: null },
    };
    const fetch = crearFetchFalso({
      'GET /api/yo': () => respuestaJson(200, ORGANIZADOR_ESPOL),
      [`GET /api/eventos/${EVENTO_PUBLICO.id}`]: () => respuestaJson(200, { evento: paraOrganizador }),
    });
    renderizarApp(`/eventos/${EVENTO_PUBLICO.id}`, { fetch, token: 'tok' });

    expect((await screen.findByText('Cupos para estudiantes de ESPOL')).nextElementSibling?.textContent).toBe('15');
    expect(screen.getByText('Cupos para otras universidades').nextElementSibling?.textContent).toBe('5');
    expect(screen.queryByText('Cupos para ti')).toBeNull();
  });

  it('R10.3 al reservar se muestra la confirmación con sede e instrucciones en la misma pantalla', async () => {
    const usuario = userEvent.setup();
    const fetch = crearFetchFalso({
      'GET /api/yo': () => respuestaJson(200, ESTUDIANTE_UG),
      [`GET /api/eventos/${EVENTO_PUBLICO.id}`]: () => respuestaJson(200, { evento: EVENTO_PUBLICO }),
      [`POST /api/eventos/${EVENTO_PUBLICO.id}/reservas`]: () =>
        respuestaJson(201, {
          reserva: { eventoId: EVENTO_PUBLICO.id, tipo: 'EXTERNA', creadaEn: '2029-12-01T12:00:00.000Z' },
          evento: {
            id: EVENTO_PUBLICO.id,
            titulo: EVENTO_PUBLICO.titulo,
            inicio: EVENTO_PUBLICO.inicio,
            fin: EVENTO_PUBLICO.fin,
            modalidad: 'PRESENCIAL',
            universidadAnfitriona: 'ESPOL',
          },
          sede: { campus: 'Campus Prosperina', lugar: 'Edificio 11, aula 201' },
          instrucciones: 'Ingresa por la garita principal con tu cédula.',
        }),
    });
    renderizarApp(`/eventos/${EVENTO_PUBLICO.id}`, { fetch, token: 'tok' });

    await usuario.click(await screen.findByRole('button', { name: 'Reservar' }));

    const confirmacion = await screen.findByRole('status', { name: '¡Reserva confirmada!' });
    expect(within(confirmacion).getByText('Campus Prosperina · Edificio 11, aula 201')).toBeTruthy();
    expect(within(confirmacion).getByText('Ingresa por la garita principal con tu cédula.')).toBeTruthy();
    expect(screen.getByRole('heading', { level: 1, name: /Taller de robótica básica/ })).toBeTruthy();
    expect(fetch.llamadas.filter((l) => l.metodo === 'POST')).toHaveLength(1);
  });

  it('R10.3 si la recarga tras reservar falla, la confirmación sigue visible y se puede reintentar solo la lectura', async () => {
    const usuario = userEvent.setup();
    const actualizado: EventoApi = {
      ...EVENTO_PUBLICO,
      disponibles: { internos: 15, externos: 4 },
      elegibilidad: { estado: 'YA_RESERVADO', texto: 'Ya tienes una reserva en este evento.', tipo: 'EXTERNA', disponibles: 4 },
    };
    const lecturas = [
      () => respuestaJson(200, { evento: EVENTO_PUBLICO }),
      () => respuestaJson(500, { codigo: 'ERROR_INTERNO', mensaje: 'Ocurrió un error inesperado.', idSolicitud: 'id-500' }),
      () => respuestaJson(200, { evento: actualizado }),
    ];
    let n = 0;
    const fetch = crearFetchFalso({
      'GET /api/yo': () => respuestaJson(200, ESTUDIANTE_UG),
      [`GET /api/eventos/${EVENTO_PUBLICO.id}`]: () => (lecturas[n++] ?? lecturas[2]!)(),
      [`POST /api/eventos/${EVENTO_PUBLICO.id}/reservas`]: () =>
        respuestaJson(201, {
          reserva: { eventoId: EVENTO_PUBLICO.id, tipo: 'EXTERNA', creadaEn: '2029-12-01T12:00:00.000Z' },
          evento: {
            id: EVENTO_PUBLICO.id,
            titulo: EVENTO_PUBLICO.titulo,
            inicio: EVENTO_PUBLICO.inicio,
            fin: EVENTO_PUBLICO.fin,
            modalidad: 'PRESENCIAL',
            universidadAnfitriona: 'ESPOL',
          },
          sede: { campus: 'Campus Prosperina', lugar: 'Edificio 11, aula 201' },
          instrucciones: 'Ingresa por la garita principal con tu cédula.',
        }),
    });
    renderizarApp(`/eventos/${EVENTO_PUBLICO.id}`, { fetch, token: 'tok' });

    await usuario.click(await screen.findByRole('button', { name: 'Reservar' }));

    const aviso = await screen.findByRole('alert');
    expect(aviso.textContent).toMatch(/No pudimos actualizar los cupos disponibles/);
    const confirmacion = screen.getByRole('status', { name: '¡Reserva confirmada!' });
    expect(within(confirmacion).getByText('Campus Prosperina · Edificio 11, aula 201')).toBeTruthy();
    expect(within(confirmacion).getByText('Ingresa por la garita principal con tu cédula.')).toBeTruthy();
    expect(screen.getByRole('heading', { level: 1, name: /Taller de robótica básica/ })).toBeTruthy();

    await usuario.click(within(aviso).getByRole('button', { name: 'Reintentar' }));

    await waitFor(() => expect(screen.queryByRole('alert')).toBeNull());
    expect(screen.getByRole('status', { name: '¡Reserva confirmada!' })).toBeTruthy();
    expect(screen.getByText('4')).toBeTruthy();
    expect(screen.getByText('Ya reservaste')).toBeTruthy();
    expect(fetch.llamadas.filter((l) => l.metodo === 'POST')).toHaveLength(1);
    expect(fetch.llamadas.filter((l) => l.metodo === 'GET' && l.url === `/api/eventos/${EVENTO_PUBLICO.id}`)).toHaveLength(3);
  });

  it('R10.3 si la reserva es virtual, la confirmación incluye el Enlace_Acceso', async () => {
    const usuario = userEvent.setup();
    const virtual = { ...EVENTO_PUBLICO, modalidad: 'VIRTUAL' as const, sede: undefined };
    const fetch = crearFetchFalso({
      'GET /api/yo': () => respuestaJson(200, ESTUDIANTE_UG),
      [`GET /api/eventos/${virtual.id}`]: () => respuestaJson(200, { evento: virtual }),
      [`POST /api/eventos/${virtual.id}/reservas`]: () =>
        respuestaJson(201, {
          reserva: { eventoId: virtual.id, tipo: 'EXTERNA', creadaEn: '2029-12-01T12:00:00.000Z' },
          evento: { id: virtual.id, titulo: virtual.titulo, inicio: virtual.inicio, fin: virtual.fin, modalidad: 'VIRTUAL', universidadAnfitriona: 'ESPOL' },
          instrucciones: 'Conéctate 5 minutos antes.',
          enlaceAcceso: 'https://example.com/sala-demo',
        }),
    });
    renderizarApp(`/eventos/${virtual.id}`, { fetch, token: 'tok' });

    await usuario.click(await screen.findByRole('button', { name: 'Reservar' }));

    const confirmacion = await screen.findByRole('status', { name: '¡Reserva confirmada!' });
    expect(within(confirmacion).getByRole('link', { name: 'https://example.com/sala-demo' })).toBeTruthy();
  });

  it('R20.3 si la API rechaza la reserva se muestra el mensaje de la Respuesta_Error', async () => {
    const usuario = userEvent.setup();
    const fetch = crearFetchFalso({
      'GET /api/yo': () => respuestaJson(200, ESTUDIANTE_UG),
      [`GET /api/eventos/${EVENTO_PUBLICO.id}`]: () => respuestaJson(200, { evento: EVENTO_PUBLICO }),
      [`POST /api/eventos/${EVENTO_PUBLICO.id}/reservas`]: () =>
        respuestaJson(409, { codigo: 'YA_RESERVADO', mensaje: 'Ya tienes una reserva en este evento.', idSolicitud: 'id-409' }),
    });
    renderizarApp(`/eventos/${EVENTO_PUBLICO.id}`, { fetch, token: 'tok' });

    await usuario.click(await screen.findByRole('button', { name: 'Reservar' }));

    expect((await screen.findByRole('alert')).textContent).toBe('Ya tienes una reserva en este evento.');
    expect(screen.queryByRole('status', { name: '¡Reserva confirmada!' })).toBeNull();
  });

  it('R7.9 el Organizador ve la ficha sin botón de reservar', async () => {
    renderizarApp(`/eventos/${EVENTO_PUBLICO.id}`, { fetch: fetchConCuenta(ORGANIZADOR_ESPOL), token: 'tok' });

    expect(await screen.findByRole('heading', { name: /Taller de robótica básica/ })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Reservar' })).toBeNull();
  });
});

describe('Estado_Elegibilidad y motivo de restricción', () => {
  const TEXTO_SOLO_PROPIA = 'Solo para estudiantes de ESPOL.';
  const SOLO_PROPIA: EventoApi = {
    ...EVENTO_PUBLICO,
    politica: 'SOLO_PROPIA',
    cupoExterno: 0,
    cupoInterno: 20,
    disponibles: { internos: 20, externos: 0 },
    elegibilidad: { estado: 'NO_PUEDE_RESERVAR', motivo: 'SOLO_UNIVERSIDAD_ANFITRIONA', texto: TEXTO_SOLO_PROPIA, tipo: 'EXTERNA', disponibles: 0 },
  };

  /** Etiqueta de elegibilidad que contiene el texto indicado. */
  const etiquetaCon = (texto: string | RegExp, contenedor: HTMLElement = document.body) =>
    within(contenedor).getByText(texto).closest('.elegibilidad') as HTMLElement;

  it('R7.7 la ficha muestra el texto del motivo junto al botón y asociado con aria-describedby', async () => {
    const fetch = crearFetchFalso({
      'GET /api/yo': () => respuestaJson(200, ESTUDIANTE_UG),
      [`GET /api/eventos/${SOLO_PROPIA.id}`]: () => respuestaJson(200, { evento: SOLO_PROPIA }),
    });
    renderizarApp(`/eventos/${SOLO_PROPIA.id}`, { fetch, token: 'tok' });

    const boton = await screen.findByRole('button', { name: 'Reservar' });
    const descripcion = document.getElementById(boton.getAttribute('aria-describedby') ?? '');
    expect(descripcion?.textContent).toBe(`No puedes reservar. ${TEXTO_SOLO_PROPIA}`);
    expect(descripcion?.parentElement).toBe(boton.parentElement);
  });

  it('R7.8 con NO_PUEDE_RESERVAR el botón sigue visible y habilitado, y el clic llega a la API', async () => {
    const usuario = userEvent.setup();
    const fetch = crearFetchFalso({
      'GET /api/yo': () => respuestaJson(200, ESTUDIANTE_UG),
      [`GET /api/eventos/${SOLO_PROPIA.id}`]: () => respuestaJson(200, { evento: SOLO_PROPIA }),
      [`POST /api/eventos/${SOLO_PROPIA.id}/reservas`]: () =>
        respuestaJson(403, { codigo: 'SOLO_UNIVERSIDAD_ANFITRIONA', mensaje: TEXTO_SOLO_PROPIA, idSolicitud: 'id-403' }),
    });
    renderizarApp(`/eventos/${SOLO_PROPIA.id}`, { fetch, token: 'tok' });

    const boton = await screen.findByRole('button', { name: 'Reservar' });
    expect((boton as HTMLButtonElement).disabled).toBe(false);
    await usuario.click(boton);

    expect((await screen.findByRole('alert')).textContent).toBe(TEXTO_SOLO_PROPIA);
    expect(fetch.llamadas.filter((l) => l.metodo === 'POST' && l.url === `/api/eventos/${SOLO_PROPIA.id}/reservas`)).toHaveLength(1);
  });

  it('R7.9 el Organizador ve el catálogo y la ficha sin botón de reservar', async () => {
    const paraOrganizador: EventoApi = {
      ...EVENTO_PUBLICO,
      elegibilidad: { estado: 'NO_PUEDE_RESERVAR', motivo: 'NO_ES_ESTUDIANTE', texto: 'Solo los estudiantes pueden reservar.', disponibles: null },
    };
    const fetch = crearFetchFalso({
      'GET /api/yo': () => respuestaJson(200, ORGANIZADOR_ESPOL),
      'GET /api/eventos': () => respuestaJson(200, { eventos: [paraOrganizador] }),
      [`GET /api/eventos/${paraOrganizador.id}`]: () => respuestaJson(200, { evento: paraOrganizador }),
    });
    const vista = renderizarApp('/catalogo', { fetch, token: 'tok' });
    expect(await screen.findByRole('link', { name: paraOrganizador.titulo })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Reservar' })).toBeNull();
    vista.unmount();

    renderizarApp(`/eventos/${paraOrganizador.id}`, { fetch, token: 'tok' });
    expect(await screen.findByRole('heading', { level: 1, name: /Taller de robótica básica/ })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Reservar' })).toBeNull();
  });

  it('R10.4 tras un 403 se muestra el motivo y se relee la ficha con la elegibilidad y los cupos actuales', async () => {
    const usuario = userEvent.setup();
    const TEXTO_NO_INVITADA = 'Este evento admite estudiantes de ESPOL y UCSG.';
    // La ficha mostrada está desactualizada (dice que puede reservar); la API decide con datos actuales.
    const antes: EventoApi = { ...EVENTO_PUBLICO, politica: 'INVITADAS', invitadas: ['UCSG'] };
    const despues: EventoApi = {
      ...antes,
      disponibles: { internos: 15, externos: 2 },
      elegibilidad: { estado: 'NO_PUEDE_RESERVAR', motivo: 'UNIVERSIDAD_NO_INVITADA', texto: TEXTO_NO_INVITADA, tipo: 'EXTERNA', disponibles: 2 },
    };
    const lecturas = [antes, despues];
    let n = 0;
    const fetch = crearFetchFalso({
      'GET /api/yo': () => respuestaJson(200, ESTUDIANTE_UG),
      [`GET /api/eventos/${antes.id}`]: () => respuestaJson(200, { evento: lecturas[Math.min(n++, 1)] }),
      [`POST /api/eventos/${antes.id}/reservas`]: () =>
        respuestaJson(403, { codigo: 'UNIVERSIDAD_NO_INVITADA', mensaje: TEXTO_NO_INVITADA, idSolicitud: 'id-403' }),
    });
    renderizarApp(`/eventos/${antes.id}`, { fetch, token: 'tok' });

    expect(await screen.findByText('Puedes reservar')).toBeTruthy();
    expect(screen.getByText('Cupos para ti').nextElementSibling?.textContent).toBe('5 (externos)');
    await usuario.click(screen.getByRole('button', { name: 'Reservar' }));

    const aviso = await screen.findByRole('alert');
    expect(aviso.textContent).toBe(TEXTO_NO_INVITADA);
    await waitFor(() => expect(screen.getByText('Cupos para ti').nextElementSibling?.textContent).toBe('2 (externos)'));
    expect(screen.queryByText('Puedes reservar')).toBeNull();
    expect(etiquetaCon('No puedes reservar.').textContent).toBe(`No puedes reservar. ${TEXTO_NO_INVITADA}`);
    // El botón sigue visible (Req. 7.8) y queda descrito por la etiqueta y el aviso del rechazo.
    const boton = screen.getByRole('button', { name: 'Reservar' });
    const ids = (boton.getAttribute('aria-describedby') ?? '').split(' ');
    expect(ids).toContain(aviso.id);
    expect(fetch.llamadas.filter((l) => l.metodo === 'GET' && l.url === `/api/eventos/${antes.id}`)).toHaveLength(2);
  });

  it('R14.7 la etiqueta de elegibilidad tiene texto además del icono, en la tarjeta y en la ficha', async () => {
    const fetch = crearFetchFalso({
      'GET /api/yo': () => respuestaJson(200, ESTUDIANTE_UG),
      'GET /api/eventos': () => respuestaJson(200, { eventos: [SOLO_PROPIA] }),
      [`GET /api/eventos/${SOLO_PROPIA.id}`]: () => respuestaJson(200, { evento: SOLO_PROPIA }),
    });
    const vista = renderizarApp('/catalogo', { fetch, token: 'tok' });
    const tarjeta = (await screen.findByRole('link', { name: SOLO_PROPIA.titulo })).closest('li') as HTMLElement;
    const enTarjeta = etiquetaCon('No puedes reservar.', tarjeta);
    expect(enTarjeta.textContent).toBe(`No puedes reservar. ${TEXTO_SOLO_PROPIA}`);
    expect(enTarjeta.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true');
    vista.unmount();

    renderizarApp(`/eventos/${SOLO_PROPIA.id}`, { fetch, token: 'tok' });
    await screen.findByRole('heading', { level: 1, name: /Taller de robótica básica/ });
    const enFicha = etiquetaCon('No puedes reservar.');
    expect(enFicha.textContent).toBe(`No puedes reservar. ${TEXTO_SOLO_PROPIA}`);
    expect(enFicha.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true');
  });

  it('R14.7 YA_RESERVADO muestra "Ya reservaste", deshabilita el botón y muestra el enlace que envía la API', async () => {
    const reservado: EventoApi = {
      ...EVENTO_PUBLICO,
      modalidad: 'HIBRIDA',
      enlaceAcceso: 'https://example.com/sala-demo',
      elegibilidad: { estado: 'YA_RESERVADO', texto: 'Ya tienes una reserva en este evento.', tipo: 'EXTERNA', disponibles: 4 },
    };
    const fetch = crearFetchFalso({
      'GET /api/yo': () => respuestaJson(200, ESTUDIANTE_UG),
      [`GET /api/eventos/${reservado.id}`]: () => respuestaJson(200, { evento: reservado }),
    });
    renderizarApp(`/eventos/${reservado.id}`, { fetch, token: 'tok' });

    await screen.findByText('Ya reservaste');
    const etiqueta = etiquetaCon('Ya reservaste');
    expect(etiqueta.textContent).toBe('Ya reservaste');
    expect(etiqueta.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true');
    expect((screen.getByRole('button', { name: 'Reservar' }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByRole('link', { name: 'https://example.com/sala-demo' })).toBeTruthy();
  });

  const ERROR_500 = { codigo: 'ERROR_INTERNO', mensaje: 'Ocurrió un error inesperado.', idSolicitud: 'id-500' };
  const RESERVA_CREADA = {
    reserva: { eventoId: EVENTO_PUBLICO.id, tipo: 'EXTERNA', creadaEn: '2029-12-01T12:00:00.000Z' },
    evento: {
      id: EVENTO_PUBLICO.id,
      titulo: EVENTO_PUBLICO.titulo,
      inicio: EVENTO_PUBLICO.inicio,
      fin: EVENTO_PUBLICO.fin,
      modalidad: 'PRESENCIAL',
      universidadAnfitriona: 'ESPOL',
    },
    sede: { campus: 'Campus Prosperina', lugar: 'Edificio 11, aula 201' },
    instrucciones: 'Ingresa por la garita principal con tu cédula.',
  };

  /** Ficha que se lee bien la primera vez y falla (500) en toda relectura posterior. */
  const fetchConRelecturaFallida = (post: () => Response) => {
    let lecturas = 0;
    return crearFetchFalso({
      'GET /api/yo': () => respuestaJson(200, ESTUDIANTE_UG),
      [`GET /api/eventos/${EVENTO_PUBLICO.id}`]: () =>
        lecturas++ === 0 ? respuestaJson(200, { evento: EVENTO_PUBLICO }) : respuestaJson(500, ERROR_500),
      [`POST /api/eventos/${EVENTO_PUBLICO.id}/reservas`]: post,
    });
  };

  const lecturasDeFicha = (fetch: ReturnType<typeof crearFetchFalso>) =>
    fetch.llamadas.filter((l) => l.metodo === 'GET' && l.url === `/api/eventos/${EVENTO_PUBLICO.id}`).length;

  it('R7.7 R10.3 tras un 201 con la relectura fallida, la etiqueta dice "Ya reservaste" y los cupos quedan pendientes', async () => {
    const usuario = userEvent.setup();
    const fetch = fetchConRelecturaFallida(() => respuestaJson(201, RESERVA_CREADA));
    renderizarApp(`/eventos/${EVENTO_PUBLICO.id}`, { fetch, token: 'tok' });

    expect(await screen.findByText('Puedes reservar')).toBeTruthy();
    await usuario.click(screen.getByRole('button', { name: 'Reservar' }));

    const aviso = await screen.findByRole('alert');
    expect(aviso.textContent).toMatch(/No pudimos actualizar los cupos disponibles/);
    expect(screen.queryByText('Puedes reservar')).toBeNull();
    expect(etiquetaCon('Ya reservaste').textContent).toBe('Ya reservaste');
    expect(screen.getByRole('status', { name: '¡Reserva confirmada!' })).toBeTruthy();
    expect(screen.getByText('Cupos para ti').nextElementSibling?.textContent).toBe('Pendiente de actualizar');

    await usuario.click(within(aviso).getByRole('button', { name: 'Reintentar' }));

    await waitFor(() => expect(lecturasDeFicha(fetch)).toBe(3));
    expect(screen.queryByText('Puedes reservar')).toBeNull();
    expect(screen.getByText('Ya reservaste')).toBeTruthy();
    expect(fetch.llamadas.filter((l) => l.metodo === 'POST')).toHaveLength(1);
  });

  it('R7.7 R10.4 tras un 409 CUPOS_EXTERNOS_AGOTADOS con la relectura fallida, la etiqueta muestra el motivo y los cupos quedan pendientes', async () => {
    const usuario = userEvent.setup();
    const TEXTO_AGOTADOS = 'Ya no quedan cupos para otras universidades.';
    const fetch = fetchConRelecturaFallida(() =>
      respuestaJson(409, { codigo: 'CUPOS_EXTERNOS_AGOTADOS', mensaje: TEXTO_AGOTADOS, idSolicitud: 'id-409' }),
    );
    renderizarApp(`/eventos/${EVENTO_PUBLICO.id}`, { fetch, token: 'tok' });

    expect(await screen.findByText('Puedes reservar')).toBeTruthy();
    expect(screen.getByText('Cupos para ti').nextElementSibling?.textContent).toBe('5 (externos)');
    await usuario.click(screen.getByRole('button', { name: 'Reservar' }));

    await waitFor(() => expect(screen.getAllByRole('alert')).toHaveLength(2));
    expect(screen.queryByText('Puedes reservar')).toBeNull();
    expect(etiquetaCon('No puedes reservar.').textContent).toBe(`No puedes reservar. ${TEXTO_AGOTADOS}`);
    expect(screen.getByText('Cupos para ti').nextElementSibling?.textContent).toBe('Pendiente de actualizar');
    expect(screen.queryByText('5 (externos)')).toBeNull();
    // El botón sigue visible para el estudiante (Req. 7.8).
    expect(screen.getByRole('button', { name: 'Reservar' })).toBeTruthy();

    const avisoLectura = screen.getAllByRole('alert').find((a) => /No pudimos actualizar/.test(a.textContent ?? ''))!;
    await usuario.click(within(avisoLectura).getByRole('button', { name: 'Reintentar' }));

    await waitFor(() => expect(lecturasDeFicha(fetch)).toBe(3));
    expect(etiquetaCon('No puedes reservar.').textContent).toBe(`No puedes reservar. ${TEXTO_AGOTADOS}`);
    expect(fetch.llamadas.filter((l) => l.metodo === 'POST')).toHaveLength(1);
  });

  it('R7.10 la ficha no muestra enlace de acceso si la API no lo envía', async () => {
    const virtual = { ...EVENTO_PUBLICO, modalidad: 'VIRTUAL' as const, sede: undefined };
    const fetch = crearFetchFalso({
      'GET /api/yo': () => respuestaJson(200, ESTUDIANTE_UG),
      [`GET /api/eventos/${virtual.id}`]: () => respuestaJson(200, { evento: virtual }),
    });
    renderizarApp(`/eventos/${virtual.id}`, { fetch, token: 'tok' });

    await screen.findByRole('heading', { level: 1, name: /Taller de robótica básica/ });
    expect(screen.queryByText('Enlace de acceso')).toBeNull();
  });
});

describe('Publicar evento', () => {
  it('R6.18 el formulario tiene 3 secciones y valida con el esquema del core antes de enviar', async () => {
    const usuario = userEvent.setup();
    const fetch = fetchConCuenta(ORGANIZADOR_ESPOL);
    renderizarApp('/org/eventos/nuevo', { fetch, token: 'tok' });

    expect(await screen.findByRole('group', { name: 'Información del evento' })).toBeTruthy();
    expect(screen.getByRole('group', { name: 'Fecha y lugar' })).toBeTruthy();
    expect(screen.getByRole('group', { name: 'Inscripción' })).toBeTruthy();

    await usuario.click(screen.getByRole('button', { name: 'Publicar evento' }));

    const titulo = screen.getByLabelText('Título');
    expect(titulo.getAttribute('aria-invalid')).toBe('true');
    const idError = titulo.getAttribute('aria-describedby') ?? '';
    expect(document.getElementById(idError)?.textContent).toBe('El título es obligatorio.');
    expect(fetch.llamadas.filter((l) => l.metodo === 'POST')).toHaveLength(0);
  });

  it('R6.17 los errores por campo de la API se muestran junto al campo y tras 201 se abre la ficha', async () => {
    const usuario = userEvent.setup();
    let intentos = 0;
    const fetch = crearFetchFalso({
      'GET /api/yo': () => respuestaJson(200, ORGANIZADOR_ESPOL),
      'POST /api/eventos': () => {
        intentos++;
        if (intentos === 1) {
          return respuestaJson(400, {
            codigo: 'VALIDACION',
            mensaje: 'Revisa los campos marcados.',
            idSolicitud: 'id-400',
            campos: [{ campo: 'inicio', mensaje: 'El inicio debe ser posterior al momento actual.' }],
          });
        }
        return respuestaJson(201, { evento: EVENTO_PUBLICO });
      },
      [`GET /api/eventos/${EVENTO_PUBLICO.id}`]: () => respuestaJson(200, { evento: EVENTO_PUBLICO }),
    });
    renderizarApp('/org/eventos/nuevo', { fetch, token: 'tok' });

    await usuario.type(await screen.findByLabelText('Título'), 'Taller de robótica básica');
    await usuario.type(screen.getByLabelText('Descripción'), 'Armamos un robot seguidor de línea.');
    await usuario.type(screen.getByLabelText('Nombre del facilitador'), 'Ana Ficticia');
    await usuario.type(screen.getByLabelText('Fecha'), '2030-01-10');
    await usuario.type(screen.getByLabelText('Hora de inicio'), '10:00');
    await usuario.type(screen.getByLabelText('Hora de fin'), '12:00');
    await usuario.type(screen.getByLabelText('Lugar (edificio, aula o punto de encuentro)'), 'Edificio 11');
    await usuario.type(screen.getByLabelText('Instrucciones para visitantes'), 'Ingresa por la garita principal.');
    await usuario.type(screen.getByLabelText('Aforo'), '20');
    await usuario.type(screen.getByLabelText('Cupo externo (para otras universidades)'), '5');
    expect(screen.getByText('Cupo interno resultante: 15')).toBeTruthy();

    await usuario.click(screen.getByRole('button', { name: 'Publicar evento' }));
    const horaInicio = screen.getByLabelText('Hora de inicio');
    await waitFor(() => expect(horaInicio.getAttribute('aria-invalid')).toBe('true'));
    expect(document.getElementById(horaInicio.getAttribute('aria-describedby') ?? '')?.textContent).toBe(
      'El inicio debe ser posterior al momento actual.',
    );

    await usuario.click(screen.getByRole('button', { name: 'Publicar evento' }));
    expect(await screen.findByRole('heading', { level: 1, name: /Taller de robótica básica/ })).toBeTruthy();
    const cuerpo = JSON.parse(String(fetch.llamadas.find((l) => l.metodo === 'POST')?.init?.body));
    expect(cuerpo).toMatchObject({ fecha: '2030-01-10', horaInicio: '10:00', aforo: 20, cupoExterno: 5, politica: 'PUBLICO_GENERAL' });
    expect(cuerpo).not.toHaveProperty('clubId');
    expect(cuerpo).not.toHaveProperty('universidadAnfitriona');
  });
});

describe('Mis reservas', () => {
  const PRESENCIAL: MiReservaApi = {
    eventoId: EVENTO_PUBLICO.id,
    titulo: EVENTO_PUBLICO.titulo,
    inicio: EVENTO_PUBLICO.inicio,
    fin: EVENTO_PUBLICO.fin,
    modalidad: 'PRESENCIAL',
    universidadAnfitriona: 'ESPOL',
    club: EVENTO_PUBLICO.club,
    sede: { campus: 'Campus Prosperina', lugar: 'Edificio 11, aula 201' },
    instrucciones: 'Ingresa por la garita principal con tu cédula.',
    tipo: 'EXTERNA',
    creadaEn: '2029-12-01T12:00:00.000Z',
    asistencia: '2030-01-10T15:30:00.000Z',
    esDemo: true,
  };
  const VIRTUAL: MiReservaApi = {
    ...PRESENCIAL,
    eventoId: 'evt-2',
    titulo: 'Charla virtual de datos abiertos',
    inicio: '2030-01-12T20:00:00.000Z',
    fin: '2030-01-12T21:00:00.000Z',
    modalidad: 'VIRTUAL',
    universidadAnfitriona: 'UCSG',
    club: { id: 'demo-club-ucsg', nombre: 'Asociación de Datos Ficticia', tipo: 'ASOCIACION' },
    sede: undefined,
    instrucciones: 'Conéctate 5 minutos antes.',
    enlaceAcceso: 'https://example.com/sala-demo',
    asistencia: null,
  };

  const fetchMisReservas = (reservas: MiReservaApi[]) =>
    crearFetchFalso({
      'GET /api/yo': () => respuestaJson(200, ESTUDIANTE_UG),
      'GET /api/yo/reservas': () => respuestaJson(200, { reservas }),
    });

  it('R10.1 muestra cada reserva con fecha en Guayaquil, anfitriona, sede, instrucciones, enlace y asistencia', async () => {
    renderizarApp('/mis-reservas', { fetch: fetchMisReservas([PRESENCIAL, VIRTUAL]), token: 'tok' });

    const enlace = await screen.findByRole('link', { name: PRESENCIAL.titulo });
    expect(enlace.getAttribute('href')).toBe(`/eventos/${PRESENCIAL.eventoId}`);
    const presencial = enlace.closest('li') as HTMLElement;
    expect(within(presencial).getByText('Club de Robótica Ficticio')).toBeTruthy();
    expect(within(presencial).getByText('ESPOL')).toBeTruthy();
    // 15:00 UTC = 10:00 en Guayaquil (UTC-5).
    expect(within(presencial).getByText(/jue 10 ene 2030, 10:00 – 12:00/)).toBeTruthy();
    expect(within(presencial).getByText('Campus Prosperina · Edificio 11, aula 201')).toBeTruthy();
    expect(within(presencial).getByText(PRESENCIAL.instrucciones)).toBeTruthy();
    expect(within(presencial).getByText('Asistencia registrada')).toBeTruthy();
    expect(within(presencial).queryByText('Enlace de acceso')).toBeNull();

    const virtual = screen.getByRole('link', { name: VIRTUAL.titulo }).closest('li') as HTMLElement;
    expect(within(virtual).getByText('Asociación de Datos Ficticia')).toBeTruthy();
    expect(within(virtual).getByText('UCSG')).toBeTruthy();
    expect(within(virtual).getByText(/sáb 12 ene 2030, 15:00 – 16:00/)).toBeTruthy();
    expect(within(virtual).getByRole('link', { name: 'https://example.com/sala-demo' })).toBeTruthy();
    expect(within(virtual).getByText(VIRTUAL.instrucciones)).toBeTruthy();
    expect(within(virtual).getByText('Pendiente')).toBeTruthy();
    expect(within(virtual).queryByText('Sede')).toBeNull();
  });

  it('R14.4 sin reservas muestra un estado vacío con enlace al catálogo', async () => {
    renderizarApp('/mis-reservas', { fetch: fetchMisReservas([]), token: 'tok' });

    expect(await screen.findByText('Aún no tienes reservas')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Explorar el catálogo' }).getAttribute('href')).toBe('/catalogo');
  });

  it('R14.5 si la API falla muestra el error y Reintentar vuelve a pedir las reservas', async () => {
    const usuario = userEvent.setup();
    let n = 0;
    const fetch = crearFetchFalso({
      'GET /api/yo': () => respuestaJson(200, ESTUDIANTE_UG),
      'GET /api/yo/reservas': () =>
        n++ === 0
          ? respuestaJson(500, { codigo: 'ERROR_INTERNO', mensaje: 'Ocurrió un error inesperado.', idSolicitud: 'id-500' })
          : respuestaJson(200, { reservas: [PRESENCIAL] }),
    });
    renderizarApp('/mis-reservas', { fetch, token: 'tok' });

    const aviso = await screen.findByRole('alert');
    expect(aviso.textContent).toMatch(/Ocurrió un error inesperado/);
    await usuario.click(within(aviso).getByRole('button', { name: 'Reintentar' }));

    expect(await screen.findByRole('link', { name: PRESENCIAL.titulo })).toBeTruthy();
  });

  /**
   * Ficha que acepta la reserva (201) y `GET /yo/reservas` que responde, en orden, cada lista de
   * `listas` (la última se repite). Registra las esperas pedidas entre reconsultas.
   */
  function escenarioReservaReciente(listas: MiReservaApi[][]) {
    let n = 0;
    const esperas: number[] = [];
    const fetch = crearFetchFalso({
      'GET /api/yo': () => respuestaJson(200, ESTUDIANTE_UG),
      'GET /api/eventos': () => respuestaJson(200, { eventos: [EVENTO_PUBLICO] }),
      [`GET /api/eventos/${EVENTO_PUBLICO.id}`]: () => respuestaJson(200, { evento: EVENTO_PUBLICO }),
      [`POST /api/eventos/${EVENTO_PUBLICO.id}/reservas`]: () =>
        respuestaJson(201, {
          reserva: { eventoId: EVENTO_PUBLICO.id, tipo: 'EXTERNA', creadaEn: '2029-12-01T12:00:00.000Z' },
          evento: {
            id: EVENTO_PUBLICO.id,
            titulo: EVENTO_PUBLICO.titulo,
            inicio: EVENTO_PUBLICO.inicio,
            fin: EVENTO_PUBLICO.fin,
            modalidad: 'PRESENCIAL',
            universidadAnfitriona: 'ESPOL',
          },
          sede: PRESENCIAL.sede,
          instrucciones: PRESENCIAL.instrucciones,
        }),
      'GET /api/yo/reservas': () => respuestaJson(200, { reservas: listas[Math.min(n++, listas.length - 1)] }),
    });
    const esperar = async (ms: number) => {
      esperas.push(ms);
    };
    const consultas = () => fetch.llamadas.filter((l) => l.url === '/api/yo/reservas').length;
    return { fetch, esperas, esperar, consultas };
  }

  async function reservarYAbrirMisReservas(usuario: ReturnType<typeof userEvent.setup>) {
    await usuario.click(await screen.findByRole('button', { name: 'Reservar' }));
    await screen.findByRole('status', { name: '¡Reserva confirmada!' });
    await usuario.click(within(screen.getByRole('navigation', { name: 'Principal' })).getByRole('link', { name: 'Mis reservas' }));
  }

  it('R10.1 si la primera lista aún no trae la reserva recién creada, se reconsulta y se muestra sin estado vacío', async () => {
    const usuario = userEvent.setup();
    const e = escenarioReservaReciente([[], [PRESENCIAL]]);
    renderizarApp(`/eventos/${EVENTO_PUBLICO.id}`, { fetch: e.fetch, token: 'tok', esperar: e.esperar });

    await reservarYAbrirMisReservas(usuario);

    expect(await screen.findByRole('link', { name: PRESENCIAL.titulo })).toBeTruthy();
    expect(screen.queryByText('Aún no tienes reservas')).toBeNull();
    expect(screen.queryByText(/puede tardar unos segundos/)).toBeNull();
    expect(e.consultas()).toBe(2);
    expect(e.esperas).toEqual([500]);
  });

  it('R10.1 si el desfase persiste tras 3 reconsultas, avisa con "Actualizar" en lugar del estado vacío', async () => {
    const usuario = userEvent.setup();
    const e = escenarioReservaReciente([[], [], [], [], [PRESENCIAL]]);
    renderizarApp(`/eventos/${EVENTO_PUBLICO.id}`, { fetch: e.fetch, token: 'tok', esperar: e.esperar });

    await reservarYAbrirMisReservas(usuario);

    expect(await screen.findByText('Tu reserva reciente puede tardar unos segundos en aparecer.')).toBeTruthy();
    expect(screen.queryByText('Aún no tienes reservas')).toBeNull();
    expect(e.consultas()).toBe(4);
    expect(e.esperas).toEqual([500, 1000, 2000]);

    await usuario.click(screen.getByRole('button', { name: 'Actualizar' }));

    expect(await screen.findByRole('link', { name: PRESENCIAL.titulo })).toBeTruthy();
    expect(screen.queryByText(/puede tardar unos segundos/)).toBeNull();
    expect(e.consultas()).toBe(5);
  });

  it('R10.1 cerrar sesión olvida las reservas recientes: al volver a ingresar, una lista vacía es definitiva', async () => {
    const usuario = userEvent.setup();
    const e = escenarioReservaReciente([[]]);
    renderizarApp(`/eventos/${EVENTO_PUBLICO.id}`, { fetch: e.fetch, token: 'tok', esperar: e.esperar });

    await usuario.click(await screen.findByRole('button', { name: 'Reservar' }));
    await screen.findByRole('status', { name: '¡Reserva confirmada!' });
    await usuario.click(screen.getByRole('button', { name: 'Cerrar sesión' }));
    await usuario.type(await screen.findByLabelText('Correo'), 'est1@ug.demo.test');
    await usuario.type(screen.getByLabelText('Contraseña'), 'clave-de-prueba-1');
    await usuario.click(screen.getByRole('button', { name: 'Ingresar' }));
    await usuario.click(within(await screen.findByRole('navigation', { name: 'Principal' })).getByRole('link', { name: 'Mis reservas' }));

    expect(await screen.findByText('Aún no tienes reservas')).toBeTruthy();
    expect(e.consultas()).toBe(1);
    expect(e.esperas).toEqual([]);
  });

  it('R1.10 un Organizador que abre Mis reservas ve un aviso de acceso no permitido sin pedir reservas', async () => {
    const fetch = fetchConCuenta(ORGANIZADOR_ESPOL);
    renderizarApp('/mis-reservas', { fetch, token: 'tok' });

    expect(await screen.findByRole('heading', { name: 'Acceso no permitido' })).toBeTruthy();
    expect(fetch.llamadas.some((l) => l.url === '/api/yo/reservas')).toBe(false);
  });
});

describe('Filtro del catálogo', () => {
  const EVENTO_UG: EventoApi = {
    ...EVENTO_PUBLICO,
    id: 'evt-ug',
    titulo: 'Charla de redes en UG',
    universidadAnfitriona: 'UG',
    club: { id: 'demo-club-ug', nombre: 'Rama de Redes Ficticia', tipo: 'RAMA' },
  };
  const fetchFiltro = () =>
    crearFetchFalso({
      'GET /api/yo': () => respuestaJson(200, ESTUDIANTE_UG),
      'GET /api/eventos': () => respuestaJson(200, { eventos: [EVENTO_PUBLICO, EVENTO_UG] }),
      'GET /api/eventos?universidad=UG': () => respuestaJson(200, { eventos: [EVENTO_UG] }),
      'GET /api/eventos?universidad=UCSG': () => respuestaJson(200, { eventos: [] }),
    });

  it('R7.4 elegir una universidad pide el catálogo filtrado, muestra solo sus eventos y actualiza la URL', async () => {
    const usuario = userEvent.setup();
    const fetch = fetchFiltro();
    renderizarApp('/catalogo', { fetch, token: 'tok' });

    expect(await screen.findByRole('link', { name: EVENTO_PUBLICO.titulo })).toBeTruthy();
    const filtro = screen.getByLabelText('Universidad anfitriona') as HTMLSelectElement;
    expect([...filtro.options].map((o) => o.textContent)).toEqual(['Todas', 'ESPOL', 'UG', 'UCSG']);

    await usuario.selectOptions(filtro, 'UG');

    expect(await screen.findByRole('link', { name: EVENTO_UG.titulo })).toBeTruthy();
    await waitFor(() => expect(screen.queryByRole('link', { name: EVENTO_PUBLICO.titulo })).toBeNull());
    expect(ubicacionActual()).toBe('/catalogo?universidad=UG');
    expect(fetch.llamadas.map((l) => l.url)).toContain('/api/eventos?universidad=UG');

    await usuario.selectOptions(filtro, 'Todas');
    expect(await screen.findByRole('link', { name: EVENTO_PUBLICO.titulo })).toBeTruthy();
    expect(ubicacionActual()).toBe('/catalogo');
  });

  it('R7.4 abrir /catalogo?universidad=UCSG aplica el filtro y sin eventos ofrece ver todas', async () => {
    const usuario = userEvent.setup();
    renderizarApp('/catalogo?universidad=UCSG', { fetch: fetchFiltro(), token: 'tok' });

    expect(await screen.findByText('No hay eventos próximos de UCSG')).toBeTruthy();
    expect((screen.getByLabelText('Universidad anfitriona') as HTMLSelectElement).value).toBe('UCSG');
    await usuario.click(screen.getByRole('button', { name: 'Ver todas las universidades' }));

    expect(await screen.findByRole('link', { name: EVENTO_UG.titulo })).toBeTruthy();
    expect(ubicacionActual()).toBe('/catalogo');
  });

  /** Respuesta controlada desde la prueba: se resuelve cuando la prueba llama a `responder`. */
  function respuestaControlada() {
    let responder!: (r: Response) => void;
    const promesa = new Promise<Response>((resolve) => {
      responder = resolve;
    });
    return { promesa, responder };
  }

  /** Deja que la web procese una respuesta tardía antes de comprobar que no cambió nada. */
  const procesarPendientes = () => act(() => new Promise<void>((resolve) => setTimeout(resolve, 30)));

  it.each([
    ['con éxito', () => respuestaJson(200, { eventos: [EVENTO_PUBLICO] })],
    ['con error', () => respuestaJson(500, { codigo: 'ERROR_INTERNO', mensaje: 'Ocurrió un error inesperado.', idSolicitud: 'id-500' })],
  ])('R7.4 una respuesta tardía de un filtro anterior (%s) no reemplaza la del filtro vigente', async (_caso, tardia) => {
    const usuario = userEvent.setup();
    const espol = respuestaControlada();
    const ug = respuestaControlada();
    const fetch = crearFetchFalso({
      'GET /api/yo': () => respuestaJson(200, ESTUDIANTE_UG),
      'GET /api/eventos': () => respuestaJson(200, { eventos: [EVENTO_PUBLICO, EVENTO_UG] }),
      'GET /api/eventos?universidad=ESPOL': () => espol.promesa,
      'GET /api/eventos?universidad=UG': () => ug.promesa,
    });
    renderizarApp('/catalogo', { fetch, token: 'tok' });
    expect(await screen.findByRole('link', { name: EVENTO_UG.titulo })).toBeTruthy();
    const filtro = screen.getByLabelText('Universidad anfitriona') as HTMLSelectElement;

    await usuario.selectOptions(filtro, 'ESPOL');
    await usuario.selectOptions(filtro, 'UG');
    await waitFor(() => expect(fetch.llamadas.map((l) => l.url)).toContain('/api/eventos?universidad=UG'));

    // La última elección (UG) responde primero; la de ESPOL llega después.
    ug.responder(respuestaJson(200, { eventos: [EVENTO_UG] }));
    expect(await screen.findByRole('link', { name: EVENTO_UG.titulo })).toBeTruthy();
    espol.responder(tardia());
    await procesarPendientes();

    expect(filtro.value).toBe('UG');
    expect(ubicacionActual()).toBe('/catalogo?universidad=UG');
    expect(screen.getByRole('link', { name: EVENTO_UG.titulo })).toBeTruthy();
    expect(screen.queryByRole('link', { name: EVENTO_PUBLICO.titulo })).toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('R7.4 un valor desconocido en la URL se trata como Todas y no llega a la API', async () => {
    const fetch = fetchFiltro();
    renderizarApp('/catalogo?universidad=MIT', { fetch, token: 'tok' });

    expect(await screen.findByRole('link', { name: EVENTO_PUBLICO.titulo })).toBeTruthy();
    expect((screen.getByLabelText('Universidad anfitriona') as HTMLSelectElement).value).toBe('');
    expect(fetch.llamadas.some((l) => l.url.includes('MIT'))).toBe(false);
  });
});

describe('URL compartible y retorno tras el inicio de sesión', () => {
  async function ingresar() {
    const usuario = userEvent.setup();
    await usuario.type(await screen.findByLabelText('Correo'), 'est1@ug.demo.test');
    await usuario.type(screen.getByLabelText('Contraseña'), 'clave-de-prueba-1');
    await usuario.click(screen.getByRole('button', { name: 'Ingresar' }));
  }

  it('R7.11 R7.12 sin Sesion, /eventos/X lleva a /ingresar?destino=%2Feventos%2FX y tras ingresar vuelve a la ficha', async () => {
    renderizarApp(`/eventos/${EVENTO_PUBLICO.id}`, { fetch: fetchConCuenta(ESTUDIANTE_UG), token: null });

    expect(await screen.findByLabelText('Correo')).toBeTruthy();
    expect(ubicacionActual()).toBe(`/ingresar?destino=%2Feventos%2F${EVENTO_PUBLICO.id}`);
    await ingresar();

    expect(await screen.findByRole('heading', { level: 1, name: /Taller de robótica básica/ })).toBeTruthy();
    expect(ubicacionActual()).toBe(`/eventos/${EVENTO_PUBLICO.id}`);
  });

  it('R7.12 el destino conserva la consulta: el catálogo filtrado se reabre tras ingresar', async () => {
    const fetch = crearFetchFalso({
      'GET /api/yo': () => respuestaJson(200, ESTUDIANTE_UG),
      'GET /api/eventos?universidad=UG': () => respuestaJson(200, { eventos: [] }),
    });
    renderizarApp('/catalogo?universidad=UG', { fetch, token: null });

    await screen.findByLabelText('Correo');
    expect(ubicacionActual()).toBe('/ingresar?destino=%2Fcatalogo%3Funiversidad%3DUG');
    await ingresar();

    expect(await screen.findByText('No hay eventos próximos de UG')).toBeTruthy();
    expect(ubicacionActual()).toBe('/catalogo?universidad=UG');
  });

  it.each(['//evil.example', 'https://evil.example', '/\\evil.example', 'javascript:alert(1)', '%2F%2Fevil.example'])(
    'R7.13 con destino externo %s, tras ingresar se abre /catalogo',
    async (destino) => {
      renderizarApp(`/ingresar?destino=${encodeURIComponent(destino)}`, { fetch: fetchConCuenta(ESTUDIANTE_UG), token: null });

      await ingresar();

      expect(await screen.findByRole('heading', { name: 'Catálogo' })).toBeTruthy();
      expect(ubicacionActual()).toBe('/catalogo');
    },
  );

  it('R7.11 "Copiar enlace" copia la URL absoluta de la ficha y lo confirma', async () => {
    const usuario = userEvent.setup();
    renderizarApp(`/eventos/${EVENTO_PUBLICO.id}`, { fetch: fetchConCuenta(ESTUDIANTE_UG), token: 'tok' });

    await usuario.click(await screen.findByRole('button', { name: 'Copiar enlace' }));

    expect(await screen.findByText('Enlace copiado.')).toBeTruthy();
    expect(await navigator.clipboard.readText()).toBe(`${window.location.origin}/eventos/${EVENTO_PUBLICO.id}`);
  });

  it('R7.11 si el portapapeles falla, muestra el enlace en un campo de solo lectura', async () => {
    const usuario = userEvent.setup();
    const original = Object.getOwnPropertyDescriptor(window.navigator, 'clipboard');
    Object.defineProperty(window.navigator, 'clipboard', {
      configurable: true,
      value: { writeText: () => Promise.reject(new Error('Permiso denegado')) },
    });
    try {
      renderizarApp(`/eventos/${EVENTO_PUBLICO.id}`, { fetch: fetchConCuenta(ESTUDIANTE_UG), token: 'tok' });

      await usuario.click(await screen.findByRole('button', { name: 'Copiar enlace' }));

      const campo = (await screen.findByLabelText(/No pudimos copiar el enlace/)) as HTMLInputElement;
      expect(campo.readOnly).toBe(true);
      expect(campo.value).toBe(`${window.location.origin}/eventos/${EVENTO_PUBLICO.id}`);
      expect(screen.queryByText('Enlace copiado.')).toBeNull();
    } finally {
      if (original) Object.defineProperty(window.navigator, 'clipboard', original);
      else delete (window.navigator as { clipboard?: unknown }).clipboard;
    }
  });
});

describe('Sistema_Visual en las pantallas del estudiante (tarea 12.2)', () => {
  it('R14.3 mientras llega el catálogo muestra esqueletos de tarjetas y lo anuncia una vez; luego, las tarjetas', async () => {
    let responder!: (r: Response) => void;
    const pendiente = new Promise<Response>((resolve) => {
      responder = resolve;
    });
    const fetch = crearFetchFalso({
      'GET /api/yo': () => respuestaJson(200, ESTUDIANTE_UG),
      'GET /api/eventos': () => pendiente,
    });
    renderizarApp('/catalogo', { fetch, token: 'tok' });

    expect((await screen.findByText('Cargando eventos…')).getAttribute('role')).toBe('status');
    expect(document.querySelectorAll('.tarjeta-esqueleto').length).toBeGreaterThan(0);
    expect(screen.queryByRole('link', { name: EVENTO_PUBLICO.titulo })).toBeNull();

    responder(respuestaJson(200, { eventos: [EVENTO_PUBLICO] }));
    expect(await screen.findByRole('link', { name: EVENTO_PUBLICO.titulo })).toBeTruthy();
    expect(document.querySelectorAll('.tarjeta-esqueleto')).toHaveLength(0);
  });

  it('R14.4 un catálogo sin eventos explica por qué está vacío', async () => {
    const fetch = crearFetchFalso({
      'GET /api/yo': () => respuestaJson(200, ESTUDIANTE_UG),
      'GET /api/eventos': () => respuestaJson(200, { eventos: [] }),
    });
    renderizarApp('/catalogo', { fetch, token: 'tok' });

    const vacio = await screen.findByRole('region', { name: 'Todavía no hay eventos publicados' });
    expect(within(vacio).getByText('Cuando un club publique un taller, aparecerá aquí.')).toBeTruthy();
  });

  it('R14.5 si el catálogo falla muestra el error y Reintentar vuelve a pedirlo', async () => {
    const usuario = userEvent.setup();
    let n = 0;
    const fetch = crearFetchFalso({
      'GET /api/yo': () => respuestaJson(200, ESTUDIANTE_UG),
      'GET /api/eventos': () =>
        n++ === 0
          ? respuestaJson(500, { codigo: 'ERROR_INTERNO', mensaje: 'Ocurrió un error inesperado.', idSolicitud: 'id-500' })
          : respuestaJson(200, { eventos: [EVENTO_PUBLICO] }),
    });
    renderizarApp('/catalogo', { fetch, token: 'tok' });

    const aviso = await screen.findByRole('alert');
    expect(aviso.textContent).toMatch(/Ocurrió un error inesperado/);
    await usuario.click(within(aviso).getByRole('button', { name: 'Reintentar' }));

    expect(await screen.findByRole('link', { name: EVENTO_PUBLICO.titulo })).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('R14.2 R4.5 la tarjeta nombra la universidad en texto, muestra al club y marca los datos de demostración', async () => {
    renderizarApp('/catalogo', { fetch: fetchConCuenta(ESTUDIANTE_UG), token: 'tok' });

    const tarjeta = (await screen.findByRole('link', { name: EVENTO_PUBLICO.titulo })).closest('li') as HTMLElement;
    const universidad = within(tarjeta).getByText('ESPOL');
    expect(universidad.className).toContain('ui-univ-espol');
    expect(within(tarjeta).getByText('Club de Robótica Ficticio')).toBeTruthy();
    expect(within(tarjeta).getByText('Demo')).toBeTruthy();
  });

  it('R7.7 R14.7 con NO_PUEDE_RESERVAR la ficha destaca el motivo en un bloque y deja el botón Reservar visible', async () => {
    const restringido: EventoApi = {
      ...EVENTO_PUBLICO,
      politica: 'SOLO_PROPIA',
      elegibilidad: { estado: 'NO_PUEDE_RESERVAR', motivo: 'SOLO_UNIVERSIDAD_ANFITRIONA', texto: 'Solo para estudiantes de ESPOL.', tipo: 'EXTERNA', disponibles: 0 },
    };
    const fetch = crearFetchFalso({
      'GET /api/yo': () => respuestaJson(200, ESTUDIANTE_UG),
      [`GET /api/eventos/${restringido.id}`]: () => respuestaJson(200, { evento: restringido }),
    });
    renderizarApp(`/eventos/${restringido.id}`, { fetch, token: 'tok' });

    const bloque = (await screen.findByText('No puedes reservar.')).closest('.elegibilidad') as HTMLElement;
    expect(bloque.className).toContain('elegibilidad-destacada');
    expect(bloque.textContent).toBe('No puedes reservar. Solo para estudiantes de ESPOL.');
    expect(screen.getByRole('button', { name: 'Reservar' })).toBeTruthy();
  });

  it('R14.6 R10.3 la confirmación de la reserva ofrece ver Mis reservas sin salir de la ficha', async () => {
    const usuario = userEvent.setup();
    const fetch = crearFetchFalso({
      'GET /api/yo': () => respuestaJson(200, ESTUDIANTE_UG),
      [`GET /api/eventos/${EVENTO_PUBLICO.id}`]: () => respuestaJson(200, { evento: EVENTO_PUBLICO }),
      [`POST /api/eventos/${EVENTO_PUBLICO.id}/reservas`]: () =>
        respuestaJson(201, {
          reserva: { eventoId: EVENTO_PUBLICO.id, tipo: 'EXTERNA', creadaEn: '2029-12-01T12:00:00.000Z' },
          evento: { id: EVENTO_PUBLICO.id, titulo: EVENTO_PUBLICO.titulo, inicio: EVENTO_PUBLICO.inicio, fin: EVENTO_PUBLICO.fin, modalidad: 'PRESENCIAL', universidadAnfitriona: 'ESPOL' },
          sede: EVENTO_PUBLICO.sede,
          instrucciones: EVENTO_PUBLICO.instrucciones,
        }),
    });
    renderizarApp(`/eventos/${EVENTO_PUBLICO.id}`, { fetch, token: 'tok' });

    await usuario.click(await screen.findByRole('button', { name: 'Reservar' }));

    const confirmacion = await screen.findByRole('status', { name: '¡Reserva confirmada!' });
    expect(within(confirmacion).getByRole('link', { name: 'Ver mis reservas' }).getAttribute('href')).toBe('/mis-reservas');
    expect(ubicacionActual()).toBe(`/eventos/${EVENTO_PUBLICO.id}`);
  });

  it('R14.4 sin reservas, Mis reservas es un estado vacío con la acción de explorar el catálogo', async () => {
    const fetch = crearFetchFalso({
      'GET /api/yo': () => respuestaJson(200, ESTUDIANTE_UG),
      'GET /api/yo/reservas': () => respuestaJson(200, { reservas: [] }),
    });
    renderizarApp('/mis-reservas', { fetch, token: 'tok' });

    const vacio = await screen.findByRole('region', { name: 'Aún no tienes reservas' });
    expect(within(vacio).getByRole('link', { name: 'Explorar el catálogo' }).getAttribute('href')).toBe('/catalogo');
  });
});

describe('Formulario de publicación: comportamiento (tarea 12.2)', () => {
  const abrirFormulario = async () => {
    const usuario = userEvent.setup();
    renderizarApp('/org/eventos/nuevo', { fetch: fetchConCuenta(ORGANIZADOR_ESPOL), token: 'tok' });
    await screen.findByRole('group', { name: 'Inscripción' });
    return usuario;
  };
  const elegirPolitica = (usuario: ReturnType<typeof userEvent.setup>, texto: string) =>
    usuario.selectOptions(screen.getByLabelText('¿Quién puede reservar?'), texto);

  it('R6.19 con Invitadas se ofrecen solo las dos universidades distintas de la anfitriona', async () => {
    const usuario = await abrirFormulario();
    expect(screen.queryByRole('group', { name: 'Universidades invitadas' })).toBeNull();

    await elegirPolitica(usuario, 'Mi universidad y universidades invitadas');

    const grupo = screen.getByRole('group', { name: 'Universidades invitadas' });
    expect(within(grupo).getAllByRole('checkbox').map((c) => (c.parentElement?.textContent ?? '').trim())).toEqual(['UG', 'UCSG']);
    expect(within(grupo).queryByLabelText('ESPOL')).toBeNull();
  });

  it('R6.19 R15.3 sin universidades invitadas el error se muestra en el grupo y cada casilla lo cita con aria-describedby', async () => {
    const usuario = await abrirFormulario();
    // La regla de invitadas solo se evalúa cuando el resto del formulario es válido.
    await usuario.type(screen.getByLabelText('Título'), 'Taller de robótica básica');
    await usuario.type(screen.getByLabelText('Descripción'), 'Armamos un robot seguidor de línea.');
    await usuario.type(screen.getByLabelText('Nombre del facilitador'), 'Ana Ficticia');
    await usuario.type(screen.getByLabelText('Fecha'), '2030-01-10');
    await usuario.type(screen.getByLabelText('Hora de inicio'), '10:00');
    await usuario.type(screen.getByLabelText('Hora de fin'), '12:00');
    await usuario.type(screen.getByLabelText('Lugar (edificio, aula o punto de encuentro)'), 'Edificio 11');
    await usuario.type(screen.getByLabelText('Instrucciones para visitantes'), 'Ingresa por la garita principal.');
    await usuario.type(screen.getByLabelText('Aforo'), '20');
    await usuario.type(screen.getByLabelText('Cupo externo (para otras universidades)'), '5');
    await elegirPolitica(usuario, 'Mi universidad y universidades invitadas');

    await usuario.click(screen.getByRole('button', { name: 'Publicar evento' }));

    const error = await screen.findByText('Elige al menos una universidad invitada.');
    expect(error.id).toBe('invitadas-error');
    for (const casilla of within(screen.getByRole('group', { name: 'Universidades invitadas' })).getAllByRole('checkbox')) {
      expect(casilla.getAttribute('aria-describedby')).toBe(error.id);
    }
  });

  it('R6.20 con Solo_Propia el cupo externo queda en 0 y deshabilitado; al cambiar de política se puede editar de nuevo', async () => {
    const usuario = await abrirFormulario();
    const cupo = screen.getByLabelText('Cupo externo (para otras universidades)') as HTMLInputElement;
    await usuario.type(cupo, '5');
    expect(cupo.value).toBe('5');

    await elegirPolitica(usuario, 'Solo estudiantes de mi universidad');

    expect(cupo.value).toBe('0');
    expect(cupo.disabled).toBe(true);
    expect(cupo.getAttribute('aria-describedby')).toBeTruthy();
    expect(screen.getByText('Con inscripción solo para tu universidad, el cupo externo es 0.')).toBeTruthy();

    await elegirPolitica(usuario, 'Estudiantes de cualquier universidad');
    expect(cupo.disabled).toBe(false);
  });

  it('R6.21 el cupo interno resultante se recalcula mientras se edita el aforo y el cupo externo', async () => {
    const usuario = await abrirFormulario();
    expect(screen.getByText('Cupo interno resultante: —')).toBeTruthy();

    await usuario.type(screen.getByLabelText('Aforo'), '30');
    await usuario.type(screen.getByLabelText('Cupo externo (para otras universidades)'), '8');
    expect(screen.getByText('Cupo interno resultante: 22')).toBeTruthy();

    await usuario.clear(screen.getByLabelText('Aforo'));
    await usuario.type(screen.getByLabelText('Aforo'), '40');
    expect(screen.getByText('Cupo interno resultante: 32')).toBeTruthy();

    // Con Solo_Propia todo el aforo es interno.
    await elegirPolitica(usuario, 'Solo estudiantes de mi universidad');
    expect(screen.getByText('Cupo interno resultante: 40')).toBeTruthy();
  });

  it('R6.21 si el cupo externo supera el aforo no se muestra un cupo interno negativo', async () => {
    const usuario = await abrirFormulario();
    await usuario.type(screen.getByLabelText('Aforo'), '10');
    await usuario.type(screen.getByLabelText('Cupo externo (para otras universidades)'), '12');

    expect(screen.getByText('Cupo interno resultante: —')).toBeTruthy();
  });

  it('R14.6 al publicar se abre la ficha con la confirmación de que el evento quedó publicado', async () => {
    const usuario = userEvent.setup();
    const fetch = crearFetchFalso({
      'GET /api/yo': () => respuestaJson(200, ORGANIZADOR_ESPOL),
      'POST /api/eventos': () => respuestaJson(201, { evento: EVENTO_PUBLICO }),
      [`GET /api/eventos/${EVENTO_PUBLICO.id}`]: () => respuestaJson(200, { evento: EVENTO_PUBLICO }),
    });
    renderizarApp('/org/eventos/nuevo', { fetch, token: 'tok' });

    await usuario.type(await screen.findByLabelText('Título'), 'Taller de robótica básica');
    await usuario.type(screen.getByLabelText('Descripción'), 'Armamos un robot seguidor de línea.');
    await usuario.type(screen.getByLabelText('Nombre del facilitador'), 'Ana Ficticia');
    await usuario.type(screen.getByLabelText('Fecha'), '2030-01-10');
    await usuario.type(screen.getByLabelText('Hora de inicio'), '10:00');
    await usuario.type(screen.getByLabelText('Hora de fin'), '12:00');
    await usuario.type(screen.getByLabelText('Lugar (edificio, aula o punto de encuentro)'), 'Edificio 11');
    await usuario.type(screen.getByLabelText('Instrucciones para visitantes'), 'Ingresa por la garita principal.');
    await usuario.type(screen.getByLabelText('Aforo'), '20');
    await usuario.type(screen.getByLabelText('Cupo externo (para otras universidades)'), '5');
    await usuario.click(screen.getByRole('button', { name: 'Publicar evento' }));

    const confirmacion = await screen.findByRole('status', { name: '¡Evento publicado!' });
    expect(confirmacion).toBeTruthy();
    expect(screen.getByRole('heading', { level: 1, name: /Taller de robótica básica/ })).toBeTruthy();
    expect(ubicacionActual()).toBe(`/eventos/${EVENTO_PUBLICO.id}`);
  });
});
