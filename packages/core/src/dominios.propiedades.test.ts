// Prueba de propiedad del dominio del correo y el Rol del auto-registro (Req. 2.2, 2.5, 2.11, 17.3).
// El oráculo es independiente del código bajo prueba: usa una tabla literal de los tres dominios
// demo y compara en minúsculas el texto que sigue a la única `@`, sin llamar a
// `universidadDeCorreo` ni leer `DOMINIOS_PERMITIDOS` para calcular el valor esperado.
//
// Identidad_Local (Req. 17.3): su registro usa `validarCorreoAutoRegistro` y
// `registroDesdeAutoRegistro`, que se cubren aquí. La ruta `/local/auth/registro` se compara con el
// disparador en `packages/api/src/triggers/preRegistro.propiedades.test.ts`.
import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { esCorreoDemoReservado, registroDesdeAutoRegistro, universidadDeCorreo, validarAutoRegistro } from './dominios';
import { ErrorPasate } from './errores';
import type { Universidad } from './tipos';

const ETIQUETA =
  'Feature: pasate-mvp, Property 2: El dominio del correo determina la Universidad y el registro siempre es Estudiante';
const NUM_RUNS = 500;

/** Tabla literal del oráculo: Dominios_Permitidos del MVP. */
const TABLA_ORACULO: Readonly<Record<string, Universidad>> = {
  'espol.demo.test': 'ESPOL',
  'ug.demo.test': 'UG',
  'ucsg.demo.test': 'UCSG',
};
const DOMINIOS_ORACULO = Object.keys(TABLA_ORACULO);

function sinBordes(correo: string): string {
  return correo.replace(/^\s+|\s+$/g, '');
}

/**
 * Universidad esperada: tras quitar los espacios de los extremos, el correo debe tener una sola
 * `@`, una parte local no vacía sin espacios ni caracteres de control, y un dominio que, en
 * minúsculas, sea exactamente una clave de la tabla.
 */
function oraculo(correo: string): Universidad | null {
  const texto = sinBordes(correo);
  const arrobas = [...texto].filter((c) => c === '@').length;
  if (arrobas !== 1) return null;
  const posicion = texto.indexOf('@');
  const local = texto.slice(0, posicion);
  if (local.length === 0 || /[\s\u0000-\u001f\u007f]/.test(local)) return null;
  const dominio = texto.slice(posicion + 1).toLowerCase();
  return DOMINIOS_ORACULO.includes(dominio) ? (TABLA_ORACULO[dominio] ?? null) : null;
}

// --- Generadores ---------------------------------------------------------------------------

type Categoria = 'PERMITIDO' | 'NO_PERMITIDO' | 'MALFORMADO' | 'ARBITRARIO';
interface CorreoPrueba {
  categoria: Categoria;
  correo: string;
}

const arbLocal = fc.stringMatching(/^[A-Za-z0-9][A-Za-z0-9._+-]{0,29}$/);
const arbBorde = fc.array(fc.constantFrom(' ', '\t', '\n', '\u00a0'), { maxLength: 3 }).map((a) => a.join(''));
const arbEtiqueta = fc.stringMatching(/^[a-z0-9]([a-z0-9-]{0,10}[a-z0-9])?$/);
const arbPermitido = fc.mixedCase(fc.constantFrom(...DOMINIOS_ORACULO));

const arbDominioNoPermitido = fc.mixedCase(
  fc.oneof(
    fc.domain().filter((d) => !DOMINIOS_ORACULO.includes(d.toLowerCase())),
    fc.tuple(arbEtiqueta, arbPermitido).map(([e, d]) => `${e}.${d}`), // subdominio
    fc.tuple(arbPermitido, arbEtiqueta).map(([d, e]) => `${d}.${e}`), // sufijo con punto
    fc.tuple(arbPermitido, arbEtiqueta).map(([d, e]) => `${d}${e}`), // sufijo pegado
    fc.tuple(arbEtiqueta, arbPermitido).map(([e, d]) => `${e}${d}`), // prefijo
    fc.constantFrom(
      'espol.edu.ec',
      'ug.edu.ec',
      'ucsg.edu.ec',
      'gmail.com',
      'demo.test',
      'espol.demo',
      'constructor',
      '__proto__',
      'hasownproperty',
    ),
  ),
);

function enBordes(arb: fc.Arbitrary<string>): fc.Arbitrary<string> {
  return fc.tuple(arbBorde, arb, arbBorde).map(([a, c, b]) => `${a}${c}${b}`);
}

// Los correos de las Cuentas_Demo se rechazan con CORREO_RESERVADO (cubierto en dominios.test.ts);
// se excluyen aquí para que la propiedad trate solo del dominio.
const arbCorreoPermitido = enBordes(
  fc
    .tuple(arbLocal, arbPermitido)
    .map(([l, d]) => `${l}@${d}`)
    .filter((c) => !esCorreoDemoReservado(c)),
);

const arbCorreoNoPermitido = enBordes(fc.tuple(arbLocal, arbDominioNoPermitido).map(([l, d]) => `${l}@${d}`));

const arbCorreoMalformado = enBordes(
  fc.oneof(
    fc.tuple(arbLocal, arbPermitido).map(([l, d]) => `${l}${d}`), // sin @
    fc.tuple(arbLocal, arbPermitido, arbPermitido).map(([l, d, e]) => `${l}@${d}@${e}`), // varias @
    fc.tuple(arbLocal, arbPermitido).map(([l, d]) => `${l}@@${d}`),
    fc.tuple(arbLocal, arbLocal, arbPermitido).map(([l, m, d]) => `${l}@${m}@${d}`),
    arbPermitido.map((d) => `@${d}`), // parte local vacía
    arbLocal.map((l) => `${l}@`), // dominio vacío
    fc.tuple(arbLocal, arbLocal, arbPermitido).map(([l, m, d]) => `${l} ${m}@${d}`), // espacio interno
    fc
      .tuple(arbLocal, fc.constantFrom('\u0000', '\u0007', '\u001f', '\u007f'), arbPermitido)
      .map(([l, c, d]) => `${l}${c}@${d}`), // carácter de control
    fc.constant(''),
  ),
);

const arbCorreoArbitrario = fc
  .oneof(fc.string({ unit: 'binary', maxLength: 40 }), fc.emailAddress())
  .filter((c) => !esCorreoDemoReservado(c));

const arbCorreo: fc.Arbitrary<CorreoPrueba> = fc.oneof(
  arbCorreoPermitido.map((correo) => ({ categoria: 'PERMITIDO' as const, correo })),
  arbCorreoNoPermitido.map((correo) => ({ categoria: 'NO_PERMITIDO' as const, correo })),
  arbCorreoMalformado.map((correo) => ({ categoria: 'MALFORMADO' as const, correo })),
  arbCorreoArbitrario.map((correo) => ({ categoria: 'ARBITRARIO' as const, correo })),
);

/** Comprueba que el generador produce lo que su categoría promete (evita un oráculo vacuo). */
function verificarCategoria({ categoria, correo }: CorreoPrueba): void {
  if (categoria === 'PERMITIDO') expect(oraculo(correo)).not.toBeNull();
  else if (categoria !== 'ARBITRARIO') expect(oraculo(correo)).toBeNull();
}

const arbNombre = fc.string({ minLength: 1, maxLength: 60 });

// --- Propiedades ---------------------------------------------------------------------------

describe(ETIQUETA, () => {
  it('R2.2 R2.5 R17.3 universidadDeCorreo coincide con el oráculo para todo correo', async () => {
    await fc.assert(
      fc.asyncProperty(arbCorreo, async (caso) => {
        verificarCategoria(caso);
        expect(universidadDeCorreo(caso.correo)).toBe(oraculo(caso.correo));
      }),
      { numRuns: NUM_RUNS },
    );
  });

  it('R2.5 R2.11 R17.3 registroDesdeAutoRegistro da la Universidad del dominio y Rol ESTUDIANTE, o lanza DOMINIO_NO_PERMITIDO', async () => {
    await fc.assert(
      fc.asyncProperty(arbCorreo, fc.uuid(), arbNombre, arbNombre, async (caso, sub, nombre, apellido) => {
        verificarCategoria(caso);
        const esperada = oraculo(caso.correo);
        if (esperada === null) {
          let error: unknown;
          try {
            registroDesdeAutoRegistro(sub, caso.correo, nombre, apellido);
          } catch (e) {
            error = e;
          }
          expect(error).toBeInstanceOf(ErrorPasate);
          expect(error).toMatchObject({ codigo: 'DOMINIO_NO_PERMITIDO' });
          return;
        }
        const registro = registroDesdeAutoRegistro(sub, caso.correo, nombre, apellido);
        expect(registro).toMatchObject({
          sub,
          universidad: esperada,
          rol: 'ESTUDIANTE',
          correo: sinBordes(caso.correo).toLowerCase(),
          creadoPorRegistro: true,
        });
        expect(registro).not.toHaveProperty('clubId');
      }),
      { numRuns: NUM_RUNS },
    );
  });

  it('R2.2 R17.3 validarAutoRegistro con contador < tope admite exactamente los correos con Universidad', async () => {
    const arbTope = fc
      .integer({ min: 1, max: 1000 })
      .chain((tope) => fc.tuple(fc.constant(tope), fc.integer({ min: 0, max: tope - 1 })));
    await fc.assert(
      fc.asyncProperty(arbCorreo, arbTope, async (caso, [tope, contador]) => {
        verificarCategoria(caso);
        const esperada = oraculo(caso.correo);
        const resultado = validarAutoRegistro(caso.correo, contador, tope);
        if (esperada === null) {
          expect(resultado).toMatchObject({ ok: false, codigo: 'DOMINIO_NO_PERMITIDO' });
        } else {
          expect(resultado).toEqual({ ok: true, universidad: esperada });
        }
      }),
      { numRuns: NUM_RUNS },
    );
  });
});
