// Disparadores de Cognito sin AWS: el contador y el registro de cuentas son dependencias
// inyectadas en memoria. La integración con DynamoDB Local está en
// `test/disparadores.integracion.test.ts`.
import { describe, expect, it } from 'vitest';
import type { DynamoDBDocumentClient } from '@aws-sdk/lib-dynamodb';
import { CORREOS_CUENTAS_DEMO, MENSAJE_CORREO_RESERVADO, type RegistroCuenta } from '@pasate/core';
import type { EntradaLog } from '../log';
import {
  esErrorTransitorio,
  MAX_REINTENTOS_REGISTRO,
  procesarPostConfirmacion,
  registradorCuentaDynamo,
  type ResultadoRegistroCuenta,
} from './postConfirmacion';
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

/** Contador en memoria con la misma semántica que el `UpdateItem` condicional de DynamoDB. */
function depsPre(contador: number, tope = 300) {
  const estado = { contador, llamadas: 0 };
  const logs: EntradaLog[] = [];
  return {
    estado,
    logs,
    deps: {
      reservarPlazaRegistro: async (t: number) => {
        estado.llamadas++;
        if (!Number.isSafeInteger(t) || t < 1 || estado.contador >= t) return false;
        estado.contador++;
        return true;
      },
      tope,
      log: (e: EntradaLog) => logs.push(e),
    },
  };
}

/** Almacén en memoria con la misma semántica que el `PutItem` condicional de DynamoDB. */
function depsPost(existentes: RegistroCuenta[] = []) {
  const cuentas = new Map(existentes.map((c) => [c.sub, c]));
  const logs: EntradaLog[] = [];
  return {
    cuentas,
    logs,
    deps: {
      registrarCuenta: async (r: RegistroCuenta): Promise<ResultadoRegistroCuenta> => {
        if (cuentas.has(r.sub)) return 'EXISTENTE';
        cuentas.set(r.sub, r);
        return 'CREADA';
      },
      log: (e: EntradaLog) => logs.push(e),
    },
  };
}

const errorAws = (name: string, extra: Record<string, unknown> = {}) => Object.assign(new Error(name), { name, ...extra });

describe('Disparador_Preregistro', () => {
  it('R2.2 rechaza un dominio no permitido con DOMINIO_NO_PERMITIDO sin consumir plaza', async () => {
    const { deps, estado } = depsPre(0);
    const evento = eventoPre('PreSignUp_SignUp', 'ana@gmail.com');
    await expect(procesarPreRegistro(evento, deps)).rejects.toThrow(
      'DOMINIO_NO_PERMITIDO: Usa un correo @espol.demo.test, @ug.demo.test o @ucsg.demo.test.',
    );
    expect(estado.llamadas).toBe(0);
    expect(estado.contador).toBe(0);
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

  it('R2.13 tope en el límite: con contador = tope − 1 consume la última plaza y el siguiente se rechaza', async () => {
    const { deps, estado } = depsPre(299, 300);
    await expect(procesarPreRegistro(eventoPre('PreSignUp_SignUp', 'ana@ug.demo.test'), deps)).resolves.toMatchObject({
      response: { autoConfirmUser: true },
    });
    expect(estado.contador).toBe(300);

    const evento = eventoPre('PreSignUp_SignUp', 'luis@ug.demo.test');
    await expect(procesarPreRegistro(evento, deps)).rejects.toThrow(
      'TOPE_REGISTROS: El cupo de cuentas de la demo está agotado.',
    );
    expect(evento.response.autoConfirmUser).toBe(false);
    expect(estado.contador).toBe(300);
  });

  it('R2.13 tope 0 rechaza siempre con TOPE_REGISTROS', async () => {
    const { deps, estado } = depsPre(0, 0);
    await expect(procesarPreRegistro(eventoPre('PreSignUp_SignUp', 'ana@ug.demo.test'), deps)).rejects.toThrow(
      /^TOPE_REGISTROS: /,
    );
    expect(estado.contador).toBe(0);
  });

  it('R2.13 un error al reservar la plaza se propaga sin autoconfirmar', async () => {
    const { deps } = depsPre(0);
    const evento = eventoPre('PreSignUp_SignUp', 'ana@ug.demo.test');
    await expect(
      procesarPreRegistro(evento, { ...deps, reservarPlazaRegistro: async () => Promise.reject(errorAws('InternalServerError')) }),
    ).rejects.toThrow('InternalServerError');
    expect(evento.response.autoConfirmUser).toBe(false);
  });

  it('R2.4 PreSignUp_AdminCreateUser (seed) valida el dominio pero no autoconfirma ni consume plaza', async () => {
    const { deps, estado } = depsPre(300, 300);
    const evento = eventoPre('PreSignUp_AdminCreateUser', 'org@ucsg.demo.test');
    const resultado = await procesarPreRegistro(evento, deps);
    expect(resultado.response).toEqual({ autoConfirmUser: false, autoVerifyEmail: false, autoVerifyPhone: false });
    expect(estado.llamadas).toBe(0);

    await expect(
      procesarPreRegistro(eventoPre('PreSignUp_AdminCreateUser', 'org@ucsg.edu.ec'), deps),
    ).rejects.toThrow(/^DOMINIO_NO_PERMITIDO: /);
  });

  it('R2.11 PreSignUp_SignUp con el correo de una Cuenta_Demo se rechaza con CORREO_RESERVADO sin consumir plaza', async () => {
    const { deps, estado } = depsPre(0);
    for (const correo of Object.values(CORREOS_CUENTAS_DEMO)) {
      const evento = eventoPre('PreSignUp_SignUp', correo.toUpperCase());
      await expect(procesarPreRegistro(evento, deps)).rejects.toThrow(`CORREO_RESERVADO: ${MENSAJE_CORREO_RESERVADO}`);
      expect(evento.response.autoConfirmUser).toBe(false);
    }
    expect(estado.llamadas).toBe(0);
    expect(estado.contador).toBe(0);
  });

  it('R4.1 PreSignUp_AdminCreateUser (seed) admite el correo de una Cuenta_Demo', async () => {
    const { deps, estado } = depsPre(0);
    const evento = eventoPre('PreSignUp_AdminCreateUser', CORREOS_CUENTAS_DEMO.orgEspol);
    await expect(procesarPreRegistro(evento, deps)).resolves.toBe(evento);
    expect(evento.response.autoConfirmUser).toBe(false);
    expect(estado.llamadas).toBe(0);
  });

  it('R2.4 otros orígenes devuelven el evento sin cambios', async () => {
    const { deps, estado } = depsPre(0);
    const evento = eventoPre('PreSignUp_ExternalProvider', 'ana@gmail.com');
    const copia = structuredClone(evento);
    expect(await procesarPreRegistro(evento, deps)).toEqual(copia);
    expect(estado.llamadas).toBe(0);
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
  it('R2.5 R2.11 crea el Registro_Cuenta con la Universidad del dominio y Rol ESTUDIANTE', async () => {
    const { deps, cuentas } = depsPost();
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
  });

  it('R2.5 repetida sobre la misma cuenta no la duplica', async () => {
    const { deps, cuentas } = depsPost();
    await procesarPostConfirmacion(eventoPost('PostConfirmation_ConfirmSignUp'), deps);
    await procesarPostConfirmacion(eventoPost('PostConfirmation_ConfirmSignUp'), deps);
    expect(cuentas.size).toBe(1);
  });

  it('R2.11 otros orígenes no hacen nada', async () => {
    const { deps, cuentas } = depsPost();
    await procesarPostConfirmacion(eventoPost('PostConfirmation_ConfirmForgotPassword'), deps);
    expect(cuentas.size).toBe(0);
  });

  it('R2.5 si no puede escribir el Registro_Cuenta registra el error sin datos personales y lo relanza', async () => {
    const { deps, logs } = depsPost();
    const fallo = errorAws('InternalServerError');
    await expect(
      procesarPostConfirmacion(eventoPost('PostConfirmation_ConfirmSignUp'), { ...deps, registrarCuenta: async () => Promise.reject(fallo) }),
    ).rejects.toBe(fallo);
    expect(logs).toEqual([expect.objectContaining({ nivel: 'error', resultado: 'ERROR', tipoError: 'InternalServerError' })]);
    expect(JSON.stringify(logs)).not.toMatch(/ana|pérez|sub-ana|@/i);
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

describe('registradorCuentaDynamo: reintentos', () => {
  const registro: RegistroCuenta = {
    sub: 'sub-ana',
    universidad: 'UG',
    rol: 'ESTUDIANTE',
    correo: 'ana@ug.demo.test',
    nombre: 'Ana',
    apellido: 'Pérez',
    intereses: [],
    esDemo: false,
    creadoPorRegistro: true,
  };

  /** Cliente que responde con la secuencia de resultados indicada (un error o `ok`). */
  function clienteSecuencia(respuestas: Array<Error | 'ok'>) {
    const envios: unknown[] = [];
    const cliente = {
      send: async (comando: unknown) => {
        envios.push(comando);
        const r = respuestas.shift();
        if (r === undefined) throw new Error('sin más respuestas');
        if (r !== 'ok') throw r;
        return {};
      },
    } as unknown as DynamoDBDocumentClient;
    return { cliente, envios };
  }

  it('R2.5 reintenta un error transitorio y crea la cuenta', async () => {
    const { cliente, envios } = clienteSecuencia([errorAws('ProvisionedThroughputExceededException'), 'ok']);
    const esperas = { n: 0 };
    const registrar = registradorCuentaDynamo(cliente, 'Tabla', async () => {
      esperas.n++;
    });
    expect(await registrar(registro)).toBe('CREADA');
    expect(envios).toHaveLength(2);
    expect(esperas.n).toBe(1);
  });

  it('R2.5 un reintento tras una escritura que sí llegó a aplicarse devuelve EXISTENTE', async () => {
    const { cliente } = clienteSecuencia([errorAws('TimeoutError'), errorAws('ConditionalCheckFailedException')]);
    expect(await registradorCuentaDynamo(cliente, 'Tabla', async () => undefined)(registro)).toBe('EXISTENTE');
  });

  it('R2.5 relanza tras agotar los reintentos', async () => {
    const respuestas = Array.from({ length: MAX_REINTENTOS_REGISTRO + 1 }, () =>
      errorAws('InternalServerError', { $metadata: { httpStatusCode: 500 } }),
    );
    const { cliente, envios } = clienteSecuencia(respuestas);
    await expect(registradorCuentaDynamo(cliente, 'Tabla', async () => undefined)(registro)).rejects.toThrow(
      'InternalServerError',
    );
    expect(envios).toHaveLength(MAX_REINTENTOS_REGISTRO + 1);
  });

  it('R2.5 no reintenta un error no transitorio', async () => {
    const { cliente, envios } = clienteSecuencia([errorAws('AccessDeniedException', { $metadata: { httpStatusCode: 400 } })]);
    await expect(registradorCuentaDynamo(cliente, 'Tabla', async () => undefined)(registro)).rejects.toThrow(
      'AccessDeniedException',
    );
    expect(envios).toHaveLength(1);
  });

  it('R2.5 clasifica los errores transitorios', () => {
    expect(esErrorTransitorio(errorAws('ThrottlingException'))).toBe(true);
    expect(esErrorTransitorio(errorAws('Desconocido', { $retryable: {} }))).toBe(true);
    expect(esErrorTransitorio(errorAws('Desconocido', { $metadata: { httpStatusCode: 503 } }))).toBe(true);
    expect(esErrorTransitorio(errorAws('ValidationException', { $metadata: { httpStatusCode: 400 } }))).toBe(false);
    expect(esErrorTransitorio('texto')).toBe(false);
  });
});
