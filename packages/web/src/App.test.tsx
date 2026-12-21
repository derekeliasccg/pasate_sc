import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import type { CuentaApi } from './api/tipos';
import { crearFetchFalso, ESTUDIANTE_UG, EVENTO_PUBLICO, ORGANIZADOR_ESPOL, renderizarApp, respuestaJson } from './prueba/apoyo';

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
  it('R1.7 un Estudiante ve Catálogo, Mis reservas, Clubes, Indicadores y Mi perfil', async () => {
    renderizarApp('/catalogo', { fetch: fetchConCuenta(ESTUDIANTE_UG), token: 'tok' });

    expect(await menuPrincipal()).toEqual(['Catálogo', 'Mis reservas', 'Clubes', 'Indicadores', 'Mi perfil']);
  });

  it('R1.8 un Organizador ve Mis eventos, Publicar evento, Mi club, Catálogo, Indicadores y Mi perfil', async () => {
    renderizarApp('/catalogo', { fetch: fetchConCuenta(ORGANIZADOR_ESPOL), token: 'tok' });

    expect(await menuPrincipal()).toEqual(['Mis eventos', 'Publicar evento', 'Mi club', 'Catálogo', 'Indicadores', 'Mi perfil']);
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
    expect(within(tarjeta).getByText('ESPOL · Club de Robótica Ficticio')).toBeTruthy();
    expect(within(tarjeta).queryByText(/demo-club-espol-robotica/)).toBeNull();
    expect(within(tarjeta).getByText(/Ana Ficticia/)).toBeTruthy();
    // 15:00 UTC = 10:00 en Guayaquil (UTC-5).
    expect(within(tarjeta).getByText(/jue 10 ene 2030, 10:00 · Presencial/)).toBeTruthy();
    expect(within(tarjeta).getByText(/Cupos para otras universidades/)).toBeTruthy();
  });

  it('R7.5 la ficha muestra facilitador, horario, sede, instrucciones, política, aforo y cupos de la bolsa', async () => {
    renderizarApp(`/eventos/${EVENTO_PUBLICO.id}`, { fetch: fetchConCuenta(ESTUDIANTE_UG), token: 'tok' });

    expect(await screen.findByRole('heading', { name: /Taller de robótica básica/ })).toBeTruthy();
    expect(screen.getByText('ESPOL · Club de Robótica Ficticio')).toBeTruthy();
    expect(screen.queryByText(/demo-club-espol-robotica/)).toBeNull();
    expect(screen.getByText('Ingeniera de demostración.')).toBeTruthy();
    expect(screen.getByText(/jue 10 ene 2030, 10:00 – 12:00/)).toBeTruthy();
    expect(screen.getByText('Campus Prosperina · Edificio 11, aula 201')).toBeTruthy();
    expect(screen.getByText(EVENTO_PUBLICO.instrucciones)).toBeTruthy();
    expect(screen.getByText('Abierto a estudiantes de cualquier universidad.')).toBeTruthy();
    expect(screen.getByText('20')).toBeTruthy();
    expect(screen.getByText('Cupos para otras universidades')).toBeTruthy();
    expect(screen.queryByText(/Cupos para estudiantes de ESPOL/)).toBeNull();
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
    const actualizado = { ...EVENTO_PUBLICO, disponibles: { internos: 15, externos: 4 } };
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
