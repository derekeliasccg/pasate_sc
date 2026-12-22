// Pruebas de /perfil (Req. 3.1–3.4, 3.7, 15.3, 15.6): campos por Rol, solo lectura, intereses con
// teclado, guardado con confirmación y errores por campo.
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import type { CuentaApi } from '../api/tipos';
import { crearFetchFalso, ESTUDIANTE_UG, ORGANIZADOR_ESPOL, renderizarApp, respuestaJson } from '../prueba/apoyo';

const ORGANIZADOR_CON_CLUB: CuentaApi = {
  ...ORGANIZADOR_ESPOL,
  club: { id: 'demo-club-espol-robotica', nombre: 'Club de Robótica Ficticio', tipo: 'CLUB' },
};

/** `GET /yo` devuelve la Cuenta vigente; `PUT /yo/perfil` la reemplaza con `alGuardar` y registra el cuerpo. */
function fetchPerfil(inicial: CuentaApi, alGuardar?: (cuerpo: Record<string, unknown>, actual: CuentaApi) => Response | CuentaApi) {
  let actual = inicial;
  const cuerpos: Record<string, unknown>[] = [];
  const fetch = crearFetchFalso({
    'GET /api/yo': () => respuestaJson(200, actual),
    'PUT /api/yo/perfil': (init) => {
      const cuerpo = JSON.parse(String(init?.body)) as Record<string, unknown>;
      cuerpos.push(cuerpo);
      const r = alGuardar?.(cuerpo, actual);
      if (r instanceof Response) return r;
      actual = r ?? actual;
      return respuestaJson(200, actual);
    },
  });
  return { fetch, cuerpos };
}

describe('Mi perfil', () => {
  it('R3.1 R3.2 R3.4 el estudiante edita nombre, apellido, carrera, semestre, intereses y presentación; lo demás es solo lectura', async () => {
    renderizarApp('/perfil', { fetch: fetchPerfil(ESTUDIANTE_UG).fetch, token: 'tok' });

    const solo = await screen.findByLabelText('Datos de tu cuenta (solo lectura)');
    expect(within(solo).getByText('est1@ug.demo.test')).toBeTruthy();
    expect(within(solo).getByText('UG')).toBeTruthy();
    expect(within(solo).getByText('Estudiante')).toBeTruthy();

    for (const etiqueta of ['Nombre', 'Apellido', 'Carrera', 'Semestre (1 a 12)', 'Presentación breve', 'Intereses']) {
      expect((screen.getByLabelText(etiqueta) as HTMLInputElement).disabled).toBe(false);
    }
    // Correo, universidad, rol y club no son controles de formulario.
    expect(screen.queryByLabelText('Correo')).toBeNull();
    expect(screen.queryByLabelText('Universidad')).toBeNull();
    expect(screen.queryByLabelText('Rol')).toBeNull();
    expect(screen.queryByLabelText('Club')).toBeNull();
    expect(screen.queryByRole('link', { name: 'Ir a Mi club' })).toBeNull();
  });

  it('R3.1 R3.3 R3.4 el organizador ve nombre, apellido, su club en solo lectura y el enlace a Mi club', async () => {
    renderizarApp('/perfil', { fetch: fetchPerfil(ORGANIZADOR_CON_CLUB).fetch, token: 'tok' });

    const solo = await screen.findByLabelText('Datos de tu cuenta (solo lectura)');
    expect(within(solo).getByText('org@espol.demo.test')).toBeTruthy();
    expect(within(solo).getByText('ESPOL')).toBeTruthy();
    expect(within(solo).getByText('Organizador')).toBeTruthy();
    expect(within(solo).getByText('Club de Robótica Ficticio')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Ir a Mi club' }).getAttribute('href')).toBe('/org/club');

    expect((screen.getByLabelText('Nombre') as HTMLInputElement).disabled).toBe(false);
    expect((screen.getByLabelText('Apellido') as HTMLInputElement).disabled).toBe(false);
    for (const etiqueta of ['Carrera', 'Semestre (1 a 12)', 'Presentación breve', 'Intereses']) {
      expect(screen.queryByLabelText(etiqueta)).toBeNull();
    }
  });

  it('R3.2 R3.7 R15.6 los intereses se agregan con Enter, se quitan con el teclado y el sexto se rechaza', async () => {
    const usuario = userEvent.setup();
    renderizarApp('/perfil', { fetch: fetchPerfil(ESTUDIANTE_UG).fetch, token: 'tok' });
    const campo = await screen.findByLabelText('Intereses');

    for (const interes of ['robótica', 'nube', 'datos', 'diseño', 'música']) {
      await usuario.type(campo, `${interes}{Enter}`);
    }
    const lista = screen.getByRole('list', { name: 'Tus intereses' });
    expect(within(lista).getAllByRole('listitem')).toHaveLength(5);
    expect(screen.getByText('5 de 5 intereses')).toBeTruthy();

    await usuario.type(campo, 'otro{Enter}');
    expect(await screen.findByText('Puedes indicar hasta 5 intereses.')).toBeTruthy();
    expect(campo.getAttribute('aria-invalid')).toBe('true');
    expect(campo.getAttribute('aria-describedby')).toContain('error-intereses');
    expect(within(lista).getAllByRole('listitem')).toHaveLength(5);

    // Quitar uno con Enter devuelve el foco al campo.
    await usuario.clear(campo);
    screen.getByRole('button', { name: 'Quitar música' }).focus();
    await usuario.keyboard('{Enter}');
    expect(screen.queryByText('música')).toBeNull();
    expect(within(lista).getAllByRole('listitem')).toHaveLength(4);
    expect(document.activeElement).toBe(campo);

    // Un repetido (sin distinguir mayúsculas) se rechaza.
    await usuario.type(campo, 'ROBÓTICA{Enter}');
    expect(await screen.findByText('No repitas intereses.')).toBeTruthy();
    expect(within(lista).getAllByRole('listitem')).toHaveLength(4);
  });

  it('R3.5 R14.6 al guardar envía solo los campos del estudiante, confirma y actualiza el nombre de la sesión', async () => {
    const usuario = userEvent.setup();
    const { fetch, cuerpos } = fetchPerfil(ESTUDIANTE_UG, (cuerpo, actual) => ({
      ...actual,
      nombre: String(cuerpo.nombre),
      perfil: { ...actual.perfil, intereses: cuerpo.intereses as string[], presentacion: String(cuerpo.presentacion) },
    }));
    renderizarApp('/perfil', { fetch, token: 'tok' });

    const nombre = await screen.findByLabelText('Nombre');
    await usuario.clear(nombre);
    await usuario.type(nombre, 'Lucía María');
    await usuario.type(screen.getByLabelText('Intereses'), 'nube{Enter}');
    await usuario.type(screen.getByLabelText('Presentación breve'), 'Hola a todos');
    expect(screen.getByText('12 de 280 caracteres')).toBeTruthy();
    await usuario.click(screen.getByRole('button', { name: 'Guardar cambios' }));

    expect(await screen.findByText('Perfil guardado.')).toBeTruthy();
    expect(cuerpos).toEqual([
      {
        nombre: 'Lucía María',
        apellido: 'Prueba',
        carrera: 'Ingeniería',
        semestre: 5,
        intereses: ['nube'],
        presentacion: 'Hola a todos',
      },
    ]);
    // Ningún campo de identidad viaja en el cuerpo (Req. 3.6).
    for (const prohibido of ['correo', 'universidad', 'rol', 'clubId', 'club', 'sub']) {
      expect(cuerpos[0]).not.toHaveProperty(prohibido);
    }
    expect((screen.getByLabelText('Nombre') as HTMLInputElement).value).toBe('Lucía María');
    // La sesión se refrescó: el nombre nuevo aparece en la cabecera.
    await waitFor(() => expect(within(screen.getByRole('banner')).getByText(/Lucía María/)).toBeTruthy());
  });

  it('R3.5 el organizador solo envía nombre y apellido', async () => {
    const usuario = userEvent.setup();
    const { fetch, cuerpos } = fetchPerfil(ORGANIZADOR_CON_CLUB);
    renderizarApp('/perfil', { fetch, token: 'tok' });

    const apellido = await screen.findByLabelText('Apellido');
    await usuario.clear(apellido);
    await usuario.type(apellido, 'Nuevo');
    await usuario.click(screen.getByRole('button', { name: 'Guardar cambios' }));

    expect(await screen.findByText('Perfil guardado.')).toBeTruthy();
    expect(cuerpos).toEqual([{ nombre: 'Mateo', apellido: 'Nuevo' }]);
  });

  it('R3.7 R15.3 un dato inválido muestra el error junto a su campo, enlazado con aria-describedby, sin llamar a la API', async () => {
    const usuario = userEvent.setup();
    const { fetch, cuerpos } = fetchPerfil(ESTUDIANTE_UG);
    renderizarApp('/perfil', { fetch, token: 'tok' });

    const carrera = await screen.findByLabelText('Carrera');
    await usuario.clear(carrera);
    await usuario.type(carrera, 'X');
    await usuario.click(screen.getByRole('button', { name: 'Guardar cambios' }));

    const error = await screen.findByText(/carrera/i, { selector: 'p.error-campo' });
    expect(carrera.getAttribute('aria-invalid')).toBe('true');
    expect(carrera.getAttribute('aria-describedby')).toBe(error.id);
    expect(screen.queryByText('Perfil guardado.')).toBeNull();
    expect(cuerpos).toHaveLength(0);
  });

  it('R3.7 los errores por campo de la API se muestran junto a su campo', async () => {
    const usuario = userEvent.setup();
    const { fetch } = fetchPerfil(ESTUDIANTE_UG, () =>
      respuestaJson(400, {
        codigo: 'VALIDACION',
        mensaje: 'Revisa los datos.',
        idSolicitud: 'id',
        campos: [{ campo: 'presentacion', mensaje: 'La presentación no puede superar 280 caracteres.' }],
      }),
    );
    renderizarApp('/perfil', { fetch, token: 'tok' });

    await usuario.click(await screen.findByRole('button', { name: 'Guardar cambios' }));

    const error = await screen.findByText('La presentación no puede superar 280 caracteres.');
    expect(screen.getByLabelText('Presentación breve').getAttribute('aria-describedby')).toContain(error.id);
  });

  it('R14.5 un error inesperado al guardar muestra el mensaje con Reintentar, que vuelve a enviar', async () => {
    const usuario = userEvent.setup();
    let intentos = 0;
    const { fetch } = fetchPerfil(ESTUDIANTE_UG, (_c, actual) => {
      intentos++;
      return intentos === 1 ? respuestaJson(500, { codigo: 'ERROR_INTERNO', mensaje: 'Algo salió mal.', idSolicitud: 'id' }) : actual;
    });
    renderizarApp('/perfil', { fetch, token: 'tok' });

    await usuario.click(await screen.findByRole('button', { name: 'Guardar cambios' }));
    expect(await screen.findByText('Algo salió mal.')).toBeTruthy();
    await usuario.click(screen.getByRole('button', { name: 'Reintentar' }));

    expect(await screen.findByText('Perfil guardado.')).toBeTruthy();
    expect(intentos).toBe(2);
  });

  it('R14.3 R14.5 la pantalla muestra la carga y, si falla la lectura, un error con Reintentar', async () => {
    const usuario = userEvent.setup();
    let lecturas = 0;
    const fetch = crearFetchFalso({
      'GET /api/yo': () => {
        lecturas++;
        // La primera lectura es la de la Sesion; la segunda, la de la pantalla, falla una vez.
        if (lecturas === 2) return respuestaJson(500, { codigo: 'ERROR_INTERNO', mensaje: 'No pudimos cargar tu perfil.', idSolicitud: 'id' });
        return respuestaJson(200, ESTUDIANTE_UG);
      },
    });
    renderizarApp('/perfil', { fetch, token: 'tok' });

    expect(await screen.findByText('No pudimos cargar tu perfil.')).toBeTruthy();
    await usuario.click(screen.getByRole('button', { name: 'Reintentar' }));
    expect((await screen.findByLabelText('Nombre') as HTMLInputElement).value).toBe('Lucía');
  });
});
