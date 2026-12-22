// Prueba de propiedad del Disparador_Preregistro frente al dominio del correo (Req. 2.2, 2.5, 17.3).
// Las dependencias (reserva de plaza y log) están en memoria; no se usa AWS ni DynamoDB Local.
// El oráculo es independiente del código bajo prueba: tabla literal de los tres dominios demo y
// comparación en minúsculas del texto que sigue a la única `@`. Los generadores repiten los de
// `packages/core/src/dominios.propiedades.test.ts` para que cada archivo sea autónomo.
//
// Identidad_Local (Req. 17.3): el disparador se compara con `validarAutoRegistro` del core y con la
// ruta `POST /local/auth/registro` (tarea 11.1), que debe rechazar exactamente los mismos correos y
// crear el Registro_Cuenta con la Universidad del dominio y Rol ESTUDIANTE.
import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { esCorreoDemoReservado, validarAutoRegistro, type Universidad } from '@pasate/core';
import { createApp } from '../app';
import { crearIdentidadLocal } from '../identidad/local';
import type { EntradaLog } from '../log';
import { RepositorioMemoria } from '../repositorio/memoria';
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

  it('R2.2 R2.5 R2.11 R17.3 POST /local/auth/registro con contador < tope admite exactamente los correos que admite el disparador', async () => {
    // **Validates: Requirements 2.2, 2.5, 2.11, 17.3**
    await fc.assert(
      fc.asyncProperty(arbCorreo, arbContadorBajoTope, async (correo, { contador, tope }) => {
        const disparador = await ejecutar(correo, contador, tope);

        const repo = new RepositorioMemoria();
        repo.contadorRegistros = contador;
        const identidad = crearIdentidadLocal({
          credenciales: repo,
          reloj: () => new Date('2026-12-21T15:00:00.000Z'),
          env: { PASATE_ENTORNO: 'local' },
          topeRegistros: tope,
        });
        const app = createApp({
          repo,
          identidad: identidad.resolver,
          rutasIdentidadLocal: identidad.rutas,
          reloj: () => new Date('2026-12-21T15:00:00.000Z'),
          log: () => {},
          origenWeb: 'http://localhost:5173',
        });
        const res = await app.request('/local/auth/registro', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ correo, contrasena: 'claveprueba1', nombre: 'Ana', apellido: 'Pérez', carrera: 'Datos', semestre: 2 }),
        });

        const universidad = oraculo(correo);
        expect(res.status === 201).toBe(disparador.aceptado);
        if (universidad === null) {
          const cuerpo = (await res.json()) as { codigo: string; campos: { campo: string }[] };
          expect(res.status).toBe(400);
          // Un correo vacío o de más de 254 caracteres tras recortar lo rechaza antes el esquema.
          const recortado = correo.trim();
          expect(cuerpo.codigo).toBe(recortado === '' || recortado.length > 254 ? 'VALIDACION' : 'DOMINIO_NO_PERMITIDO');
          expect(cuerpo.campos.map((c) => c.campo)).toEqual(['correo']);
          expect(repo.cuentas.size + repo.credenciales.size).toBe(0);
          expect(repo.contadorRegistros).toBe(contador);
        } else {
          expect(res.status).toBe(201);
          const cuentas = [...repo.cuentas.values()];
          expect(cuentas).toHaveLength(1);
          expect(cuentas[0]).toMatchObject({ universidad, rol: 'ESTUDIANTE', creadoPorRegistro: true });
          expect(cuentas[0]).not.toHaveProperty('clubId');
          expect(repo.contadorRegistros).toBe(contador + 1);
        }
      }),
      // Cada alta admitida calcula un scrypt: 100 casos bastan y no saturan la CPU de la suite.
      { numRuns: 100 },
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
