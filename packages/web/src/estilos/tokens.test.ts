// Pruebas del Sistema_Visual: lee tokens.css (única fuente de los valores) y comprueba los pares de
// texto y fondo, las fuentes propias y la ausencia de recursos externos (CSP 'self').
import { existsSync, readFileSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { razonContraste } from './contraste';

const CARPETA = `${import.meta.dirname}/`;
const CSS = readFileSync(`${CARPETA}tokens.css`, 'utf8');

function leerVariables(css: string): Map<string, string> {
  const mapa = new Map<string, string>();
  for (const m of css.matchAll(/(--[a-z0-9-]+):\s*([^;]+);/g)) mapa.set(m[1]!, m[2]!.trim());
  return mapa;
}

const VARIABLES = leerVariables(CSS);

/** Valor hexadecimal de un token; resuelve `var(--otro)`. */
function color(nombre: string): string {
  let valor = VARIABLES.get(nombre);
  if (valor === undefined) throw new Error(`Falta el token ${nombre}`);
  for (let i = 0; i < 5; i++) {
    const ref = /^var\((--[a-z0-9-]+)\)$/.exec(valor);
    if (!ref) break;
    valor = VARIABLES.get(ref[1]!);
    if (valor === undefined) throw new Error(`Falta el token ${ref[1]}`);
  }
  return valor;
}

const PARES_TEXTO: ReadonlyArray<[texto: string, fondo: string]> = [
  ['--texto', '--fondo'],
  ['--texto', '--superficie'],
  ['--texto', '--fondo-hundido'],
  ['--texto-suave', '--fondo'],
  ['--texto-suave', '--superficie'],
  ['--texto-suave', '--fondo-hundido'],
  ['--primario-texto', '--primario'],
  ['--primario-texto', '--primario-hover'],
  ['--texto-sobre-marino', '--marino'],
  ['--texto-sobre-coral', '--coral'],
  ['--coral-texto', '--fondo'],
  ['--coral-texto', '--superficie'],
  ['--superficie', '--error'],
  ['--exito', '--exito-fondo'],
  ['--exito', '--fondo'],
  ['--aviso', '--aviso-fondo'],
  ['--aviso', '--fondo'],
  ['--error', '--error-fondo'],
  ['--error', '--fondo'],
  ['--error', '--superficie'],
  ['--info', '--info-fondo'],
  ['--univ-espol-texto', '--univ-espol-fondo'],
  ['--univ-espol-texto', '--fondo'],
  ['--univ-ug-texto', '--univ-ug-fondo'],
  ['--univ-ug-texto', '--fondo'],
  ['--univ-ucsg-texto', '--univ-ucsg-fondo'],
  ['--univ-ucsg-texto', '--fondo'],
];

describe('Sistema_Visual: contraste de los tokens', () => {
  it.each(PARES_TEXTO)('R15.5 %s sobre %s llega a 4.5:1', (texto, fondo) => {
    expect(razonContraste(color(texto), color(fondo))).toBeGreaterThanOrEqual(4.5);
  });

  it('R15.5 el coral de marca no se usa como texto: sobre crema no llega a 4.5:1', () => {
    expect(razonContraste(color('--coral'), color('--fondo'))).toBeLessThan(4.5);
    expect(razonContraste(color('--coral-texto'), color('--fondo'))).toBeGreaterThanOrEqual(4.5);
  });

  it.each([['--borde-control', '--fondo'], ['--borde-control', '--superficie'], ['--foco-color', '--fondo'], ['--foco-color', '--superficie']])(
    'R15.6 el control o el anillo de foco %s se distingue de %s (3:1)',
    (elemento, fondo) => {
      expect(razonContraste(color(elemento), color(fondo))).toBeGreaterThanOrEqual(3);
    },
  );

  it('R14.1 los colores de marca son los medidos en el logo', () => {
    expect([color('--marino'), color('--coral'), color('--crema')]).toEqual(['#141a2a', '#fc6651', '#f7f7f1']);
  });

  it('R14.2 cada universidad tiene un color propio, distinto de las otras', () => {
    const rellenos = ['--univ-espol', '--univ-ug', '--univ-ucsg'].map(color);
    const textos = ['--univ-espol-texto', '--univ-ug-texto', '--univ-ucsg-texto'].map(color);
    expect(new Set(rellenos).size).toBe(3);
    expect(new Set(textos).size).toBe(3);
    for (const c of rellenos) expect(c).not.toBe(color('--primario'));
  });

  it('R14.1 define espaciado, radios y tamaño táctil de 44 px', () => {
    for (const nombre of ['--espacio-1', '--espacio-4', '--espacio-8', '--radio-sm', '--radio-md', '--radio-lg', '--texto-base']) {
      expect(VARIABLES.has(nombre), nombre).toBe(true);
    }
    expect(VARIABLES.get('--tactil-min')).toBe('44px');
  });
});

describe('Sistema_Visual: tipografía propia', () => {
  const caras = [...CSS.matchAll(/@font-face\s*\{([^}]*)\}/g)].map((m) => m[1]!);

  it('R14.1 declara Poppins 400, 500, 600 y 700 con font-display: swap', () => {
    const pesos = caras.map((c) => /font-weight:\s*(\d+)/.exec(c)?.[1]).sort();
    expect(pesos).toEqual(['400', '500', '600', '700']);
    for (const c of caras) {
      expect(c).toMatch(/font-family:\s*'Poppins'/);
      expect(c).toMatch(/font-display:\s*swap/);
    }
  });

  it('R14.1 las fuentes son archivos propios woff2 que suman como máximo 70 KB', () => {
    let total = 0;
    for (const c of caras) {
      const ruta = /url\('([^']+)'\)/.exec(c)?.[1];
      expect(ruta).toBeDefined();
      expect(ruta).toMatch(/^\.\.\/assets\/fonts\/.+\.woff2$/);
      const archivo = resolve(CARPETA, ruta!);
      expect(existsSync(archivo), archivo).toBe(true);
      total += statSync(archivo).size;
    }
    expect(total).toBeLessThanOrEqual(70 * 1024);
  });

  it('R16.11 ninguna hoja de estilos referencia recursos externos (la CSP solo admite self)', () => {
    for (const nombre of ['tokens.css', 'base.css', 'logo.css', 'componentes.css']) {
      const css = readFileSync(`${CARPETA}${nombre}`, 'utf8');
      expect(css, nombre).not.toMatch(/https?:\/\/|@import/);
    }
  });
});
describe('Sistema_Visual: reglas de la auditoría (12.3)', () => {
  const leer = (nombre: string) => readFileSync(`${CARPETA}${nombre}`, 'utf8');

  it('R15.2 el enlace suelto tiene área táctil de al menos 44 px', () => {
    const regla = /\.enlace-tactil\s*\{([^}]*)\}/.exec(leer('componentes.css'))?.[1] ?? '';
    expect(regla).toMatch(/min-height:\s*var\(--tactil-min\)/);
  });

  it('R15.6 la barra inferior fija no tapa el control enfocado: scroll-padding-bottom cubre su alto', () => {
    const regla = /html\s*\{([^}]*)\}/.exec(leer('base.css'))?.[1] ?? '';
    expect(regla).toMatch(/scroll-padding-bottom:[^;]*var\(--alto-barra-inferior\)/);
    expect(parseInt(VARIABLES.get('--alto-barra-inferior') ?? '0', 10)).toBeGreaterThanOrEqual(64);
  });

  it('R15.1 el mensaje de error de un campo fluye en línea, sin sangría en la segunda línea', () => {
    const regla = /\.ui-campo-error\s*\{([^}]*)\}/.exec(leer('componentes.css'))?.[1] ?? '';
    expect(regla).not.toMatch(/display:\s*flex/);
  });

  it('R15.6 respeta prefers-reduced-motion', () => {
    expect(leer('base.css')).toMatch(/@media \(prefers-reduced-motion: reduce\)/);
    expect(leer('logo.css')).toMatch(/@media \(prefers-reduced-motion: no-preference\)/);
  });
});
