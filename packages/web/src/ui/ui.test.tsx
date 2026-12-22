// Pruebas de los componentes base del Sistema_Visual (tarea 12.1): render, accesibilidad básica y
// tamaño táctil. Las hojas de estilo no se cargan en jsdom, así que el tamaño de 44 px se comprueba
// leyendo la regla en componentes.css.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import {
  AvatarIniciales,
  Aviso,
  AvisoError,
  BarraNav,
  Boton,
  Campo,
  claseBoton,
  EstadoVacio,
  Esqueleto,
  Etiqueta,
  EtiquetaUniversidad,
  iniciales,
  Insignia,
  Logo,
  Tarjeta,
} from '.';

// Se leen del disco: Vitest no entrega el contenido de las hojas de estilo importadas.
const RUTA_ESTILOS = resolve(import.meta.dirname, '../estilos');
const COMPONENTES_CSS = readFileSync(resolve(RUTA_ESTILOS, 'componentes.css'), 'utf8');
const LOGO_CSS = readFileSync(resolve(RUTA_ESTILOS, 'logo.css'), 'utf8');



/** Cuerpo de la primera regla cuyo selector es exactamente `selector`. */
function regla(css: string, selector: string): string {
  const escapado = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const m = new RegExp(`(?:^|\\n)${escapado}\\s*\\{([^}]*)\\}`).exec(css);
  if (!m) throw new Error(`Falta la regla ${selector}`);
  return m[1]!;
}

describe('Boton', () => {
  it('R15.2 es un botón de tipo button, con objetivo táctil de 44 px', () => {
    render(<Boton>Reservar</Boton>);
    const boton = screen.getByRole('button', { name: 'Reservar' });
    expect(boton.getAttribute('type')).toBe('button');
    expect(regla(COMPONENTES_CSS, '.ui-boton')).toMatch(/min-height:\s*var\(--tactil-min\)/);
    expect(regla(COMPONENTES_CSS, '.ui-boton')).toMatch(/min-width:\s*var\(--tactil-min\)/);
  });

  it('R14.1 cargando lo deshabilita, lo marca ocupado y conserva el texto', () => {
    const alPulsar = vi.fn();
    render(
      <Boton cargando onClick={alPulsar}>
        Guardando
      </Boton>,
    );
    const boton = screen.getByRole('button', { name: 'Guardando' }) as HTMLButtonElement;
    expect(boton.disabled).toBe(true);
    expect(boton.getAttribute('aria-busy')).toBe('true');
  });

  it('R14.1 llama a onClick y admite las cuatro variantes', async () => {
    const alPulsar = vi.fn();
    render(
      <>
        <Boton onClick={alPulsar}>Uno</Boton>
        <Boton variante="secundario">Dos</Boton>
        <Boton variante="fantasma">Tres</Boton>
        <Boton variante="peligro">Cuatro</Boton>
      </>,
    );
    await userEvent.setup().click(screen.getByRole('button', { name: 'Uno' }));
    expect(alPulsar).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('button', { name: 'Cuatro' }).className).toContain('ui-boton-peligro');
  });
});

describe('Campo', () => {
  it('R15.3 asocia la etiqueta visible con el control y exige 44 px', () => {
    render(<Campo etiqueta="Correo" type="email" />);
    const control = screen.getByLabelText('Correo');
    expect(control.tagName).toBe('INPUT');
    expect(control.getAttribute('aria-invalid')).toBeNull();
    expect(regla(COMPONENTES_CSS, '.ui-campo-control')).toMatch(/min-height:\s*var\(--tactil-min\)/);
  });

  it('R15.3 muestra el error junto al campo y lo enlaza con aria-describedby', () => {
    render(<Campo etiqueta="Semestre" ayuda="Entre 1 y 12" error="Debe ser un entero entre 1 y 12." />);
    const control = screen.getByLabelText('Semestre');
    expect(control.getAttribute('aria-invalid')).toBe('true');
    const ids = (control.getAttribute('aria-describedby') ?? '').split(' ');
    expect(ids).toHaveLength(2);
    const textos = ids.map((id) => document.getElementById(id)?.textContent);
    expect(textos).toEqual(['Entre 1 y 12', 'Debe ser un entero entre 1 y 12.']);
  });

  it('R15.3 un select recibe los atributos de asociación con control', () => {
    render(
      <Campo
        etiqueta="Universidad"
        error="Elige una universidad."
        control={(p) => (
          <select {...p}>
            <option value="ESPOL">ESPOL</option>
          </select>
        )}
      />,
    );
    const select = screen.getByLabelText('Universidad');
    expect(select.tagName).toBe('SELECT');
    expect(select.getAttribute('aria-invalid')).toBe('true');
    expect(document.getElementById(select.getAttribute('aria-describedby')!)?.textContent).toBe('Elige una universidad.');
  });

  it('R15.3 marca como obligatorio con texto, no solo con un símbolo', () => {
    render(<Campo etiqueta="Nombre" required />);
    expect(screen.getByLabelText(/Nombre/).hasAttribute('required')).toBe(true);
    expect(screen.getByText('(obligatorio)')).toBeTruthy();
  });
});

describe('Etiqueta, Insignia y universidad', () => {
  it('R4.5 la Insignia muestra "Demo" por defecto', () => {
    render(<Insignia />);
    expect(screen.getByText('Demo')).toBeTruthy();
  });

  it('R14.7 la Etiqueta lleva texto y un icono decorativo', () => {
    render(
      <Etiqueta tono="exito" icono="exito">
        Puedes reservar
      </Etiqueta>,
    );
    const etiqueta = screen.getByText('Puedes reservar');
    expect(etiqueta.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true');
  });

  it.each([['ESPOL'], ['UG'], ['UCSG']] as const)('R14.2 %s se distingue con su nombre en texto y su color', (u) => {
    render(<EtiquetaUniversidad universidad={u} />);
    const etiqueta = screen.getByText(u);
    expect(etiqueta.className).toContain(`ui-univ-${u.toLowerCase()}`);
    expect(etiqueta.querySelector('.ui-punto-univ')?.getAttribute('aria-hidden')).toBe('true');
  });
});

describe('Tarjeta', () => {
  it('R14.1 se pinta como el elemento pedido', () => {
    render(
      <ul>
        <Tarjeta como="li" interactiva>
          Taller
        </Tarjeta>
      </ul>,
    );
    const item = screen.getByRole('listitem');
    expect(item.className).toContain('ui-tarjeta-interactiva');
    expect(item.textContent).toBe('Taller');
  });
});

describe('EstadoVacio', () => {
  it('R14.4 explica la situación y ofrece una acción siguiente', () => {
    render(
      <EstadoVacio titulo="Aún no tienes reservas" descripcion="Cuando reserves un taller aparecerá aquí.">
        <a href="/catalogo">Ver el catálogo</a>
      </EstadoVacio>,
    );
    const region = screen.getByRole('region', { name: 'Aún no tienes reservas' });
    expect(within(region).getByText('Cuando reserves un taller aparecerá aquí.')).toBeTruthy();
    expect(within(region).getByRole('link', { name: 'Ver el catálogo' })).toBeTruthy();
    expect(within(region).getByRole('heading', { level: 2 })).toBeTruthy();
  });
});

describe('Esqueleto', () => {
  it('R14.3 con etiqueta anuncia la carga una vez y oculta los bloques', () => {
    const { container } = render(<Esqueleto forma="texto" lineas={3} etiqueta="Cargando eventos" />);
    expect(screen.getByRole('status').textContent).toBe('Cargando eventos');
    const bloques = container.querySelectorAll('.ui-esqueleto');
    expect(bloques).toHaveLength(3);
    for (const b of bloques) expect(b.getAttribute('aria-hidden')).toBe('true');
  });

  it('R14.3 sin etiqueta es solo decorativo', () => {
    const { container } = render(<Esqueleto forma="bloque" />);
    expect(screen.queryByRole('status')).toBeNull();
    expect(container.firstElementChild?.getAttribute('aria-hidden')).toBe('true');
  });
});

describe('AvisoError', () => {
  it('R14.5 es una alerta con el mensaje y un botón Reintentar', async () => {
    const reintentar = vi.fn();
    render(<AvisoError mensaje="No pudimos cargar los eventos." alReintentar={reintentar} idSolicitud="abc-123" />);
    const alerta = screen.getByRole('alert');
    expect(within(alerta).getByText('No pudimos cargar los eventos.')).toBeTruthy();
    expect(within(alerta).getByText('Referencia: abc-123')).toBeTruthy();
    await userEvent.setup().click(within(alerta).getByRole('button', { name: 'Reintentar' }));
    expect(reintentar).toHaveBeenCalledTimes(1);
  });

  it('R14.5 sin alReintentar no muestra botón', () => {
    render(<AvisoError mensaje="Error." />);
    expect(screen.queryByRole('button')).toBeNull();
  });
});

describe('BarraNav', () => {
  const destinos = [
    { etiqueta: 'Catálogo', ruta: '/catalogo', icono: 'catalogo' },
    { etiqueta: 'Mis reservas', ruta: '/mis-reservas', icono: 'reservas' },
    { etiqueta: 'Mi perfil', ruta: '/perfil', icono: 'perfil' },
  ] as const;

  it('R15.2 muestra icono y texto de cada destino, marca el activo y deja 44 px', () => {
    render(
      <MemoryRouter initialEntries={['/mis-reservas']}>
        <BarraNav destinos={destinos} />
      </MemoryRouter>,
    );
    const nav = screen.getByRole('navigation', { name: 'Principal' });
    const enlaces = within(nav).getAllByRole('link');
    expect(enlaces.map((e) => e.textContent)).toEqual(['Catálogo', 'Mis reservas', 'Mi perfil']);
    for (const e of enlaces) expect(e.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true');
    const activo = within(nav).getByRole('link', { current: 'page' });
    expect(activo.textContent).toBe('Mis reservas');
    expect(regla(COMPONENTES_CSS, '.ui-barranav-enlace')).toMatch(/min-height:\s*var\(--alto-barra-inferior\)/);
  });
});

describe('AvatarIniciales', () => {
  it.each([
    ['Ana María Pérez', 'AM'],
    ['  carlos ', 'C'],
    ['', '?'],
    ['Éric Ñandú Gómez', 'ÉÑ'],
  ])('R14.1 las iniciales de "%s" son %s', (nombre, esperado) => {
    expect(iniciales(nombre)).toBe(esperado);
  });

  it('R14.2 es una imagen con el nombre completo y color de su universidad', () => {
    render(<AvatarIniciales nombre="Ana Ficticia" universidad="UG" />);
    const avatar = screen.getByRole('img', { name: 'Ana Ficticia' });
    expect(avatar.textContent).toBe('AF');
    expect(avatar.className).toContain('ui-univ-ug');
  });

  it('R14.1 decorativo se oculta a los lectores de pantalla', () => {
    render(<AvatarIniciales nombre="Ana Ficticia" decorativo />);
    expect(screen.queryByRole('img')).toBeNull();
  });
});

describe('Logo', () => {
  it('R14.1 el logo completo se anuncia como "Pásate" y muestra el nombre', () => {
    const { container } = render(<Logo />);
    expect(screen.getByRole('img', { name: 'Pásate' })).toBeTruthy();
    expect(container.querySelector('.ui-logo-nombre')?.textContent).toBe('Pasate');
    expect(container.querySelectorAll('svg')).toHaveLength(1);
  });

  it('R14.1 el símbolo solo no repite el nombre y admite el tono sobre fondo oscuro', () => {
    const { container } = render(<Logo variante="simbolo" tono="sobre-oscuro" />);
    expect(container.querySelector('.ui-logo-nombre')).toBeNull();
    expect(container.firstElementChild?.className).toContain('ui-logo-sobre-oscuro');
  });

  it('R14.1 la animación del trazo es opcional y solo con movimiento permitido', () => {
    const { container, rerender } = render(<Logo animado />);
    expect(container.querySelector('.ui-logo-animado')).toBeTruthy();
    rerender(<Logo />);
    expect(container.querySelector('.ui-logo-animado')).toBeNull();
    // La regla que dibuja el trazo vive dentro de `prefers-reduced-motion: no-preference`.
    const dentro = LOGO_CSS.slice(LOGO_CSS.indexOf('@media (prefers-reduced-motion: no-preference)'));
    expect(dentro).toContain('.ui-logo-animado .ui-logo-tinta');
    expect(LOGO_CSS.slice(0, LOGO_CSS.indexOf('@media'))).not.toMatch(/animation:\s*ui-logo-dibujar/);
  });
});

describe('Aviso (tarea 12.2)', () => {
  it('R14.6 una confirmación es un estado nombrado por su título, con icono decorativo', () => {
    const { container } = render(
      <Aviso tono="exito" titulo="¡Reserva confirmada!">
        <p>Tu cupo está reservado.</p>
      </Aviso>,
    );
    const estado = screen.getByRole('status', { name: '¡Reserva confirmada!' });
    expect(within(estado).getByRole('heading', { level: 2 })).toBeTruthy();
    expect(within(estado).getByText('Tu cupo está reservado.')).toBeTruthy();
    expect(container.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true');
    expect(estado.className).toContain('ui-aviso-exito');
  });

  it('R14.1 una nota fija usa role="note" y contiene solo su texto', () => {
    render(<Aviso role="note">Pásate es una demo.</Aviso>);
    expect(screen.getByRole('note').textContent).toBe('Pásate es una demo.');
  });
});

describe('Boton y enlaces con forma de botón (tarea 12.2)', () => {
  it('R15.2 claseBoton da a un enlace las mismas clases que el botón', () => {
    expect(claseBoton()).toBe('ui-boton ui-boton-primario');
    expect(claseBoton('secundario', true)).toBe('ui-boton ui-boton-secundario ui-boton-bloque');
  });
});

describe('EstadoVacio de página (tarea 12.2)', () => {
  it('R1.10 admite un encabezado de nivel 1 para pantallas completas', () => {
    render(<EstadoVacio nivel={1} titulo="Acceso no permitido" />);
    expect(screen.getByRole('heading', { level: 1, name: 'Acceso no permitido' })).toBeTruthy();
  });
});

describe('BarraNav con activoEn (tarea 12.2)', () => {
  const destinos = [
    { etiqueta: 'Catálogo', ruta: '/catalogo', icono: 'catalogo', activoEn: (r: string) => r.startsWith('/eventos/') || r === '/catalogo' },
    { etiqueta: 'Mi perfil', ruta: '/perfil', icono: 'perfil' },
  ] as const;

  it('R1.7 marca como activo el destino cuyo activoEn acepta la ruta actual, y solo uno', () => {
    render(
      <MemoryRouter initialEntries={['/eventos/evt-1']}>
        <BarraNav destinos={destinos} />
      </MemoryRouter>,
    );
    const nav = screen.getByRole('navigation', { name: 'Principal' });
    expect(within(nav).getAllByRole('link', { current: 'page' }).map((e) => e.textContent)).toEqual(['Catálogo']);
  });
});
