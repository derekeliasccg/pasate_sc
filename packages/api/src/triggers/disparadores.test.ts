// Disparadores de Cognito sin AWS: el contador y el registro de cuentas son dependencias
// inyectadas en memoria. La integración con DynamoDB Local está en
// `test/disparadores.integracion.test.ts`.
import { describe, expect, it } from 'vitest';
import type { RegistroCuenta } from '@pasate/core';
import type { EntradaLog } from '../log';
import { procesarPostConfirmacion, type ResultadoRegistroCuenta } from './postConfirmacion';
import { procesarPreRegistro } from './preRegistro';
import type { EventoPostConfirmacion, EventoPreRegistro } from './tipos';

const BASE = {
  version: '1',
  region: 'us-east-1',
  userPoolId: 'us-east-1_demo',
  userName: 'usuario-demo',
  callerContext: { awsSdkVersion: 'aws-sdk-js-3', clientId: 'cliente-demo' },
};

function eventoPre(triggerSource: string, email: string | undefined): EventoPreRegistro {
  return {
    ...BASE,
    triggerSource,
    request: { userAttributes: { email, given_name: 'Ana', family_name: 'Pérez' } },
    response: { autoConfirmUser: false, autoVerifyEmail: false, autoVerifyPhone: false },
  };
}

function eventoPost(
  triggerSource: string,
  atributos: Record<string, string | undefined> = {},
): EventoPostConfirmacion {
  return {
    ...BASE,
    triggerSource,
    request: {
      userAttributes: {
        sub: 'sub-ana',
        email: 'Ana@UG.demo.test',
        given_name: 'Ana',
        family_name: 'Pérez',
        ...atributos,
      },
    },
    response: {},
  };
}

function depsPre(contador: number, tope = 300) {
  const lecturas = { n: 0 };
  const logs: EntradaLog[] = [];
  return {
    lecturas,
    logs,
    deps: {
      leerContadorRegistros: async () => {
        lecturas.n++;
        return contador;
      },
      tope,
      log: (e: EntradaLog) => logs.push(e),
    },
  };
}

/** Almacén en memoria con la misma semántica que la transacción de DynamoDB. */
function depsPost(existentes: RegistroCuenta[] = []) {
  const cuentas = new Map(existentes.map((c) => [c.sub, c]));
  const estado = { contador: 0 };
  const logs: EntradaLog[] = [];
  return {
    cuentas,
    estado,
    logs,
    deps: {
      registrarCuenta: async (r: RegistroCuenta): Promise<ResultadoRegistroCuenta> => {
        if (cuentas.has(r.sub)) return 'EXISTENTE';
        cuentas.set(r.sub, r);
        estado.contador++;
        return 'CREADA';
      },
      log: (e: EntradaLog) => logs.push(e),
    },
  };
}

describe('Disparador_Preregistro', () => {
  it('R2.2 rechaza un dominio no permitido con DOMINIO_NO_PERMITIDO sin leer el contador', async () => {
    const { deps, lecturas } = depsPre(0);
    const evento = eventoPre('PreSignUp_SignUp', 'ana@gmail.com');
    await expect(procesarPreRegistro(evento, deps)).rejects.toThrow(
      'DOMINIO_NO_PERMITIDO: Usa un correo @espol.demo.test, @ug.demo.test o @ucsg.demo.test.',
    );
    expect(lecturas.n).toBe(0);
    expect(evento.response.autoConfirmUser).toBe(false);
  });

  it.each(['ana@a.espol.demo.test', 'ana@espol.demo.test.evil', '', undefined])(
    'R2.2 rechaza el correo %j',
    async (email) => {
      const { deps } = depsPre(0);
      await expect(procesarPreRegistro(eventoPre('PreSignUp_SignUp', email), deps)).rejects.toThrow(
        /^DOMINIO_NO_PERMITIDO: /,
      );
    },
  );

  it('R2.4 con dominio permitido confirma la Cuenta y no marca el correo como verificado', async () => {
    const { deps } = depsPre(0);
    const evento = eventoPre('PreSignUp_SignUp', 'Ana@ESPOL.demo.test');
    const resultado = await procesarPreRegistro(evento, deps);
    expect(resultado.response).toEqual({ autoConfirmUser: true, autoVerifyEmail: false, autoVerifyPhone: false });
  });

  it('R2.13 tope en el límite: contador = tope − 1 pasa y contador = tope rechaza', async () => {
    const debajo = depsPre(299, 300);
    await expect(procesarPreRegistro(eventoPre('PreSignUp_SignUp', 'ana@ug.demo.test'), debajo.deps)).resolves.toMatchObject({
      response: { autoConfirmUser: true },
    });

    const lleno = depsPre(300, 300);
    const evento = eventoPre('PreSignUp_SignUp', 'ana@ug.demo.test');
    await expect(procesarPreRegistro(evento, lleno.deps)).rejects.toThrow(
      'TOPE_REGISTROS: El cupo de cuentas de la demo está agotado.',
    );
    expect(evento.response.autoConfirmUser).toBe(false);
  });

  it('R2.4 PreSignUp_AdminCreateUser (seed) valida el dominio pero no autoconfirma ni lee el tope', async () => {
    const { deps, lecturas } = depsPre(300, 300);
    const evento = eventoPre('PreSignUp_AdminCreateUser', 'org@ucsg.demo.test');
    const resultado = await procesarPreRegistro(evento, deps);
    expect(resultado.response).toEqual({ autoConfirmUser: false, autoVerifyEmail: false, autoVerifyPhone: false });
    expect(lecturas.n).toBe(0);

    await expect(
      procesarPreRegistro(eventoPre('PreSignUp_AdminCreateUser', 'org@ucsg.edu.ec'), deps),
    ).rejects.toThrow(/^DOMINIO_NO_PERMITIDO: /);
  });

  it('R2.4 otros orígenes devuelven el evento sin cambios', async () => {
    const { deps, lecturas } = depsPre(0);
    const evento = eventoPre('PreSignUp_ExternalProvider', 'ana@gmail.com');
    const copia = structuredClone(evento);
    expect(await procesarPreRegistro(evento, deps)).toEqual(copia);
    expect(lecturas.n).toBe(0);
  });

  it('R16.10 los logs no incluyen el correo', async () => {
    const { deps, logs } = depsPre(0);
    await procesarPreRegistro(eventoPre('PreSignUp_SignUp', 'ana@ug.demo.test'), deps);
    await procesarPreRegistro(eventoPre('PreSignUp_SignUp', 'ana@gmail.com'), deps).catch(() => undefined);
    expect(logs.map((l) => (l.evento === 'disparador' ? l.resultado : ''))).toEqual(['ADMITIDO', 'DOMINIO_NO_PERMITIDO']);
    expect(JSON.stringify(logs)).not.toMatch(/ana|@/i);
  });
});

describe('Disparador_Postconfirmacion', () => {
  it('R2.5 R2.11 crea el Registro_Cuenta con la Universidad del dominio y Rol ESTUDIANTE y sube el contador', async () => {
    const { deps, cuentas, estado } = depsPost();
    const evento = eventoPost('PostConfirmation_ConfirmSignUp');
    expect(await procesarPostConfirmacion(evento, deps)).toBe(evento);
    expect(cuentas.get('sub-ana')).toEqual({
      sub: 'sub-ana',
      universidad: 'UG',
      rol: 'ESTUDIANTE',
      correo: 'ana@ug.demo.test',
      nombre: 'Ana',
      apellido: 'Pérez',
      intereses: [],
      esDemo: false,
      creadoPorRegistro: true,
    });
    expect(estado.contador).toBe(1);
  });

  it('R2.5 repetida sobre la misma cuenta no duplica ni sube el contador', async () => {
    const { deps, cuentas, estado } = depsPost();
    await procesarPostConfirmacion(eventoPost('PostConfirmation_ConfirmSignUp'), deps);
    await procesarPostConfirmacion(eventoPost('PostConfirmation_ConfirmSignUp'), deps);
    expect(cuentas.size).toBe(1);
    expect(estado.contador).toBe(1);
  });

  it('R2.11 otros orígenes no hacen nada', async () => {
    const { deps, cuentas, estado } = depsPost();
    await procesarPostConfirmacion(eventoPost('PostConfirmation_ConfirmForgotPassword'), deps);
    expect(cuentas.size).toBe(0);
    expect(estado.contador).toBe(0);
  });

  it('R2.2 un dominio no permitido falla sin crear la cuenta', async () => {
    const { deps, cuentas } = depsPost();
    await expect(
      procesarPostConfirmacion(eventoPost('PostConfirmation_ConfirmSignUp', { email: 'ana@gmail.com' }), deps),
    ).rejects.toMatchObject({ codigo: 'DOMINIO_NO_PERMITIDO' });
    expect(cuentas.size).toBe(0);
  });

  it('R2.5 falla si falta un atributo, sin incluir valores en el error', async () => {
    const { deps, cuentas } = depsPost();
    await expect(
      procesarPostConfirmacion(eventoPost('PostConfirmation_ConfirmSignUp', { given_name: undefined }), deps),
    ).rejects.toThrow('ATRIBUTOS_INCOMPLETOS: falta el atributo given_name.');
    expect(cuentas.size).toBe(0);
  });

  it('R16.10 los logs no incluyen correo, nombres ni el sub en claro', async () => {
    const { deps, logs } = depsPost();
    await procesarPostConfirmacion(eventoPost('PostConfirmation_ConfirmSignUp'), deps);
    expect(logs).toHaveLength(1);
    expect(logs[0]).toMatchObject({ evento: 'disparador', disparador: 'POST_CONFIRMACION', resultado: 'CREADA' });
    const texto = JSON.stringify(logs);
    expect(texto).not.toMatch(/ana|pérez|sub-ana|@/i);
  });
});
