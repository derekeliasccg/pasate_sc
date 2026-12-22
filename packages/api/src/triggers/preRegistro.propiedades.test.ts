// Prueba de propiedad del Disparador_Preregistro frente al dominio del correo (Req. 2.2, 2.5, 17.3).
// Las dependencias (reserva de plaza y log) están en memoria; no se usa AWS ni DynamoDB Local.
// El oráculo es independiente del código bajo prueba: tabla literal de los tres dominios demo y
// comparación en minúsculas del texto que sigue a la única `@`. Los generadores repiten los de
// `packages/core/src/dominios.propiedades.test.ts` para que cada archivo sea autónomo.
//
// Identidad_Local (Req. 17.3): hoy se compara el disparador con `validarAutoRegistro`, la función
// que compartirá la Identidad_Local. Cuando exista la ruta `/local/auth/registro` (tarea 11.1), se
// añadirá a este conjunto para comprobar que rechaza exactamente los mismos correos.
import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { esCorreoDemoReservado, validarAutoRegistro, type Universidad } from '@pasate/core';
import type { EntradaLog } from '../log';
import { procesarPreRegistro } from './preRegistro';
import type { EventoPreRegistro } from './tipos';

const ETIQUETA =
  'Feature: pasate-mvp, Property 2: El dominio del correo determina la Universidad y el registro siempre es Estudiante';
const NUM_RUNS = 300;

const TABLA_ORACULO: Readonly<Record<string, Universidad>> = {
  'espol.demo.test': 'ESPOL',
  'ug.demo.test': 'UG',
  'ucsg.demo.test': 'UCSG',
};
const DOMINIOS_ORACULO = Object.keys(TABLA_ORACULO);

function oraculo(correo: string): Universidad | null {
  const texto = correo.replace(/^\s+|\s+$/g, '');
  if ([...texto].filter((c) => c === '@').length !== 1) return null;
  const posicion = texto.indexOf('@');
  const local = texto.slice(0, posicion);
  if (local.length === 0 || /[\s\u0000-\u001f\u007f]/.test(local)) return null;
  const dominio = texto.slice(posicion + 1).toLowerCase();
  return DOMINIOS_ORACULO.includes(dominio) ? (TABLA_ORACULO[dominio] ?? null) : null;
}

// --- Generadores ---------------------------------------------------------------------------

const arbLocal = fc.stringMatching(/^[A-Za-z0-9][A-Za-z0-9._+-]{0,29}$/);
const arbBorde = fc.array(fc.constantFrom(' ', '\t', '\n', '\u00a0'), { maxLength: 3 }).map((a) => a.join(''));
const arbEtiqueta = fc.stringMatching(/^[a-z0-9]([a-z0-9-]{0,10}[a-z0-9])?$/);
const arbPermitido = fc.mixedCase(fc.constantFrom(...DOMINIOS_ORACULO));

const arbDominioNoPermitido = fc.mixedCase(
  fc.oneof(
    fc.domain().filter((d) => !DOMINIOS_ORACULO.includes(d.toLowerCase())),
    fc.tuple(arbEtiqueta, arbPermitido).map(([e, d]) => `${e}.${d}`),
    fc.tuple(arbPermitido, arbEtiqueta).map(([d, e]) => `${d}.${e}`),
    fc.tuple(arbPermitido, arbEtiqueta).map(([d, e]) => `${d}${e}`),
    fc.tuple(arbEtiqueta, arbPermitido).map(([e, d]) => `${e}${d}`),
    fc.constantFrom('espol.edu.ec', 'ug.edu.ec', 'ucsg.edu.ec', 'gmail.com', 'constructor', '__proto__'),
  ),
);

const arbMalformado = fc.oneof(
  fc.tuple(arbLocal, arbPermitido).map(([l, d]) => `${l}${d}`),
  fc.tuple(arbLocal, arbPermitido, arbPermitido).map(([l, d, e]) => `${l}@${d}@${e}`),
  arbPermitido.map((d) => `@${d}`),
  arbLocal.map((l) => `${l}@`),
  fc.tuple(arbLocal, arbLocal, arbPermitido).map(([l, m, d]) => `${l} ${m}@${d}`),
  fc.constant(''),
);

// Los correos de las Cuentas_Demo se rechazan con CORREO_RESERVADO (cubierto en
// disparadores.test.ts); se excluyen para que la propiedad trate solo del dominio.
const arbCorreo = fc
  .tuple(
    arbBorde,
    fc.oneof(
      fc.tuple(arbLocal, arbPermitido).map(([l, d]) => `${l}@${d}`),
      fc.tuple(arbLocal, arbDominioNoPermitido).map(([l, d]) => `${l}@${d}`),
      arbMalformado,
      fc.string({ unit: 'binary', maxLength: 40 }),
    ),
    arbBorde,
  )
  .map(([a, c, b]) => `${a}${c}${b}`)
  .filter((c) => !esCorreoDemoReservado(c));

/** Tope de 1 a 1000 y contador estrictamente por debajo. */
const arbContadorBajoTope = fc
  .integer({ min: 1, max: 1000 })
  .chain((tope) => fc.record({ tope: fc.constant(tope), contador: fc.integer({ min: 0, max: tope - 1 }) }));

function eventoSignUp(email: string): EventoPreRegistro {
  return {
    version: '1',
    region: 'us-east-1',
    userPoolId: 'us-east-1_demo',
    userName: 'usuario-demo',
    callerContext: { awsSdkVersion: 'aws-sdk-js-3', clientId: 'cliente-demo' },
    triggerSource: 'PreSignUp_SignUp',
    request: { userAttributes: { email, given_name: 'Ana', family_name: 'Pérez' } },
    response: { autoConfirmUser: false, autoVerifyEmail: false, autoVerifyPhone: false },
  };
}

type Desenlace = { aceptado: true; evento: EventoPreRegistro } | { aceptado: false; mensaje: string };

async function ejecutar(correo: string, contador: number, tope: number): Promise<Desenlace> {
  const logs: EntradaLog[] = [];
  // Plaza en memoria con la semántica del `UpdateItem` condicional: admite si contador < tope.
  let valor = contador;
  const reservarPlazaRegistro = async (t: number) => {
    if (valor >= t) return false;
    valor++;
    return true;
  };
  const deps = { reservarPlazaRegistro, tope, log: (e: EntradaLog) => logs.push(e) };
  try {
    return { aceptado: true, evento: await procesarPreRegistro(eventoSignUp(correo), deps) };
  } catch (e) {
    return { aceptado: false, mensaje: e instanceof Error ? e.message : String(e) };
  }
}

// --- Propiedades ---------------------------------------------------------------------------

describe(ETIQUETA, () => {
  it('R2.2 R2.5 PreSignUp_SignUp con contador < tope rechaza exactamente los correos sin Universidad', async () => {
    await fc.assert(
      fc.asyncProperty(arbCorreo, arbContadorBajoTope, async (correo, { contador, tope }) => {
        const desenlace = await ejecutar(correo, contador, tope);
        if (oraculo(correo) === null) {
          expect(desenlace.aceptado).toBe(false);
          if (!desenlace.aceptado) expect(desenlace.mensaje).toMatch(/^DOMINIO_NO_PERMITIDO: /);
        } else {
          expect(desenlace.aceptado).toBe(true);
          if (desenlace.aceptado) {
            expect(desenlace.evento.response.autoConfirmUser).toBe(true);
            expect(desenlace.evento.response.autoVerifyEmail).toBe(false);
          }
        }
      }),
      { numRuns: NUM_RUNS },
    );
  });

  it('R17.3 validarAutoRegistro (Identidad_Local) decide lo mismo que el disparador con contador < tope', async () => {
    await fc.assert(
      fc.asyncProperty(arbCorreo, arbContadorBajoTope, async (correo, { contador, tope }) => {
        const desenlace = await ejecutar(correo, contador, tope);
        const resultado = validarAutoRegistro(correo, contador, tope);
        expect(resultado.ok).toBe(desenlace.aceptado);
        if (resultado.ok) expect(resultado.universidad).toBe(oraculo(correo));
        else if (!desenlace.aceptado) expect(desenlace.mensaje.startsWith(`${resultado.codigo}: `)).toBe(true);
      }),
      { numRuns: NUM_RUNS },
    );
  });
});
