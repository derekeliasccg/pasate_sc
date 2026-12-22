// Pruebas del handler de Lambda con eventos de API Gateway HTTP API (payload v2) construidos a mano.
// Sin red ni AWS: la app se prueba con el repositorio en memoria (`crearAppLambda`) y el módulo
// `lambda.ts` se importa con variables de entorno simuladas solo para rutas que no tocan DynamoDB.
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { handle, type ApiGatewayRequestContextV2, type LambdaEvent } from '@hono/aws-lambda';
import { build } from 'esbuild';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { RegistroCuenta } from '@pasate/core';
import { configLambdaDesdeEntorno, crearAppLambda } from '../src/lambdaApp';
import type { EntradaLog } from '../src/log';
import { RepositorioMemoria } from '../src/repositorio/memoria';

const CLIENTE_ID = 'cliente-prueba-123';
const ORIGEN = 'https://main.app-prueba.amplifyapp.com';
const DOMINIO = 'abc123.execute-api.us-east-1.amazonaws.com';

type Claims = Record<string, string | number | boolean | string[]>;

interface OpcionesEvento {
  metodo?: string;
  ruta: string;
  claims?: Claims;
  /** `false`: el evento no trae `requestContext.authorizer`. */
  conAutorizador?: boolean;
  headers?: Record<string, string>;
  body?: string;
}

function eventoV2({ metodo = 'GET', ruta, claims, conAutorizador = true, headers = {}, body }: OpcionesEvento): LambdaEvent {
  const requestContext: ApiGatewayRequestContextV2 = {
    accountId: '123456789012',
    apiId: 'abc123',
    authentication: null,
    authorizer: claims ? { jwt: { claims, scopes: null } } : {},
    domainName: DOMINIO,
    domainPrefix: 'abc123',
    http: { method: metodo, path: ruta, protocol: 'HTTP/1.1', sourceIp: '203.0.113.10', userAgent: 'vitest' },
    requestId: randomUUID(),
    routeKey: '$default',
    stage: '$default',
    time: '21/Dec/2026:15:00:00 +0000',
    timeEpoch: Date.UTC(2026, 11, 21, 15),
  };
  if (!conAutorizador) delete (requestContext as Partial<ApiGatewayRequestContextV2>).authorizer;
  return {
    version: '2.0',
    routeKey: '$default',
    rawPath: ruta,
    rawQueryString: '',
    headers: { host: DOMINIO, ...(body ? { 'content-type': 'application/json' } : {}), ...headers },
    body: body ?? null,
    isBase64Encoded: false,
    requestContext,
  };
}

const claimsAcceso = (sub: string, cambios: Claims = {}): Claims => ({
  sub,
  token_use: 'access',
  client_id: CLIENTE_ID,
  iss: 'https://cognito-idp.us-east-1.amazonaws.com/us-east-1_Prueba',
  scope: 'aws.cognito.signin.user.admin',
  exp: '1798000000',
  ...cambios,
});

const estudiante: RegistroCuenta = {
  sub: randomUUID(),
  correo: 'lambda.prueba@ug.demo.test',
  nombre: 'Lucía',
  apellido: 'Prueba',
  universidad: 'UG',
  rol: 'ESTUDIANTE',
  carrera: 'Ingeniería de Prueba',
  semestre: 4,
  intereses: [],
  esDemo: true,
  creadoPorRegistro: false,
};

let repo: RepositorioMemoria;
let logs: EntradaLog[];
let handler: ReturnType<typeof handle>;

beforeEach(() => {
  repo = new RepositorioMemoria();
  repo.cuentas.set(estudiante.sub, estudiante);
  logs = [];
  const app = crearAppLambda({
    repo,
    clienteId: CLIENTE_ID,
    reloj: () => new Date('2026-12-21T15:00:00.000Z'),
    log: (e) => logs.push(e),
    origenWeb: ORIGEN,
    esperarReintento: async () => {},
  });
  handler = handle(app);
});

const cuerpo = (r: { body: string }) => JSON.parse(r.body) as Record<string, unknown>;

describe('Handler de Lambda con identidad del autorizador JWT', () => {
  it('R1.4 R1.5 claims válidos de un Token_Acceso: GET /yo devuelve los datos del Registro_Cuenta', async () => {
    const r = await handler(eventoV2({ ruta: '/yo', claims: claimsAcceso(estudiante.sub) }));
    expect(r.statusCode).toBe(200);
    expect(cuerpo(r)).toMatchObject({ universidad: 'UG', rol: 'ESTUDIANTE', nombre: 'Lucía', apellido: 'Prueba' });
  });

  it.each([
    ['token_use = id (Token_ID)', () => eventoV2({ ruta: '/yo', claims: claimsAcceso(estudiante.sub, { token_use: 'id' }) })],
    ['client_id de otro cliente', () => eventoV2({ ruta: '/yo', claims: claimsAcceso(estudiante.sub, { client_id: 'otro-cliente' }) })],
    ['claims sin client_id', () => eventoV2({ ruta: '/yo', claims: { sub: estudiante.sub, token_use: 'access' } })],
    ['sub vacío', () => eventoV2({ ruta: '/yo', claims: claimsAcceso('') })],
    ['autorizador sin jwt', () => eventoV2({ ruta: '/yo' })],
    ['evento sin authorizer', () => eventoV2({ ruta: '/yo', conAutorizador: false })],
  ])('R1.4 %s: 401 NO_AUTENTICADO', async (_caso, crear) => {
    const r = await handler(crear());
    expect(r.statusCode).toBe(401);
    expect(cuerpo(r)).toMatchObject({ codigo: 'NO_AUTENTICADO' });
  });

  it('R1.4 una cabecera Authorization sin claims del autorizador no autentica', async () => {
    const r = await handler(eventoV2({ ruta: '/yo', headers: { authorization: `Bearer ${estudiante.sub}` } }));
    expect(r.statusCode).toBe(401);
  });

  it('R1.5 R1.6 claims y cabeceras ajenos no cambian la Universidad ni el Rol', async () => {
    const claims = claimsAcceso(estudiante.sub, {
      'custom:universidad': 'ESPOL',
      'custom:rol': 'ORGANIZADOR',
      'cognito:groups': ['ORGANIZADOR', 'ESPOL'],
      universidad: 'UCSG',
      rol: 'ORGANIZADOR',
      clubId: 'club-ajeno',
    });
    const r = await handler(eventoV2({ ruta: '/yo', claims, headers: { 'x-universidad': 'ESPOL', 'x-rol': 'ORGANIZADOR' } }));
    expect(r.statusCode).toBe(200);
    const datos = cuerpo(r);
    expect(datos).toMatchObject({ universidad: 'UG', rol: 'ESTUDIANTE' });
    expect(datos.clubId).toBeUndefined();
  });

  it('R1.4 token válido sin Registro_Cuenta: 403 CUENTA_SIN_REGISTRO', async () => {
    const r = await handler(eventoV2({ ruta: '/yo', claims: claimsAcceso(randomUUID()) }));
    expect(r.statusCode).toBe(403);
    expect(cuerpo(r)).toMatchObject({ codigo: 'CUENTA_SIN_REGISTRO' });
  });

  it('R17.6 /local/auth/login no existe en Lambda: 404 incluso con una sesión válida', async () => {
    const r = await handler(
      eventoV2({ metodo: 'POST', ruta: '/local/auth/login', claims: claimsAcceso(estudiante.sub), body: '{"correo":"a@ug.demo.test","contrasena":"x"}' }),
    );
    expect(r.statusCode).toBe(404);
    expect(cuerpo(r)).toMatchObject({ codigo: 'NO_ENCONTRADO' });
  });

  it('R2.9 R17.6 /local/auth/registro no existe en Lambda: 404 con sesión, sin crear cuentas ni recibir contraseñas', async () => {
    const r = await handler(
      eventoV2({
        metodo: 'POST',
        ruta: '/local/auth/registro',
        claims: claimsAcceso(estudiante.sub),
        body: JSON.stringify({ correo: 'nueva@ug.demo.test', contrasena: 'claveprueba1', nombre: 'Ana', apellido: 'Prueba', carrera: 'Datos', semestre: 2 }),
      }),
    );
    expect(r.statusCode).toBe(404);
    expect(cuerpo(r)).toMatchObject({ codigo: 'NO_ENCONTRADO' });
    expect([...repo.cuentas.keys()]).toEqual([estudiante.sub]);
    expect(repo.credenciales.size).toBe(0);
    expect(repo.contadorRegistros).toBeUndefined();
  });

  it('R3.5 PUT /yo/perfil en Lambda guarda carrera y semestre del Registro_Cuenta del token', async () => {
    const r = await handler(
      eventoV2({ metodo: 'PUT', ruta: '/yo/perfil', claims: claimsAcceso(estudiante.sub), headers: { origin: ORIGEN }, body: '{"carrera":"Arquitectura","semestre":6}' }),
    );
    expect(r.statusCode).toBe(200);
    expect(cuerpo(r)).toMatchObject({ rol: 'ESTUDIANTE', perfil: { carrera: 'Arquitectura', semestre: 6 } });
    expect(repo.cuentas.get(estudiante.sub)).toMatchObject({ carrera: 'Arquitectura', semestre: 6 });
  });

  it('R1.13 en Lambda la app no añade cabeceras CORS (las gestiona API Gateway)', async () => {
    const r = await handler(eventoV2({ ruta: '/salud', headers: { origin: ORIGEN } }));
    expect(r.statusCode).toBe(200);
    const nombres = Object.keys(r.headers ?? {}).map((h) => h.toLowerCase());
    expect(nombres.filter((h) => h.startsWith('access-control-'))).toEqual([]);
  });

  it('R1.13 en Lambda un método que modifica datos desde otro origen recibe 403 ORIGEN_NO_PERMITIDO', async () => {
    const r = await handler(
      eventoV2({ metodo: 'PUT', ruta: '/yo/perfil', claims: claimsAcceso(estudiante.sub), headers: { origin: 'https://ajeno.example' }, body: '{}' }),
    );
    expect(r.statusCode).toBe(403);
    expect(cuerpo(r)).toMatchObject({ codigo: 'ORIGEN_NO_PERMITIDO' });
  });

  it('R16.10 los logs de la solicitud no incluyen el sub ni los claims', async () => {
    await handler(eventoV2({ ruta: '/yo', claims: claimsAcceso(estudiante.sub) }));
    const texto = JSON.stringify(logs);
    expect(logs.length).toBeGreaterThan(0);
    expect(texto).not.toContain(estudiante.sub);
    expect(texto).not.toContain(CLIENTE_ID);
  });
});

describe('Configuración de la Lambda', () => {
  const ENV_VALIDO = { PASATE_TABLA: 'PasateStack-Tabla', PASATE_CLIENTE_ID: CLIENTE_ID, PASATE_ORIGEN_WEB: ORIGEN, AWS_REGION: 'us-east-1' };

  it('R16.3 lee tabla, cliente y origen, sin endpoint aunque exista DYNAMO_ENDPOINT', () => {
    expect(configLambdaDesdeEntorno({ ...ENV_VALIDO, DYNAMO_ENDPOINT: 'http://localhost:8000' })).toEqual({
      dynamo: { region: 'us-east-1', tabla: 'PasateStack-Tabla' },
      clienteId: CLIENTE_ID,
      origenWeb: ORIGEN,
    });
  });

  it.each(['PASATE_TABLA', 'PASATE_CLIENTE_ID', 'PASATE_ORIGEN_WEB'])('R16.3 falta %s: error de arranque que la nombra', (nombre) => {
    const env: NodeJS.ProcessEnv = { ...ENV_VALIDO, [nombre]: '  ' };
    expect(() => configLambdaDesdeEntorno(env)).toThrow(new RegExp(`Falta la variable de entorno ${nombre}`));
  });

  it.each(['http://main.app.amplifyapp.com', 'https://main.app.amplifyapp.com/', 'https://main.app.amplifyapp.com/ruta', 'no-es-url'])(
    'R1.13 PASATE_ORIGEN_WEB inválido (%s): error de arranque',
    (origen) => {
      expect(() => configLambdaDesdeEntorno({ ...ENV_VALIDO, PASATE_ORIGEN_WEB: origen })).toThrow(/PASATE_ORIGEN_WEB debe ser un origen https/);
    },
  );
});

describe('Módulo lambda.ts', () => {
  beforeEach(() => {
    vi.resetModules();
    vi.stubEnv('AWS_LAMBDA_FUNCTION_NAME', 'PasateStack-Api');
    vi.stubEnv('AWS_REGION', 'us-east-1');
    vi.stubEnv('PASATE_TABLA', 'PasateStack-Tabla');
    vi.stubEnv('PASATE_CLIENTE_ID', CLIENTE_ID);
    vi.stubEnv('PASATE_ORIGEN_WEB', ORIGEN);
    vi.stubEnv('PASATE_ENTORNO', '');
    vi.stubEnv('PASATE_IDENTIDAD', '');
  });
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('R16.3 exporta handler: GET /salud responde 200 sin token', async () => {
    const { handler: h } = await import('../src/lambda');
    const r = await h(eventoV2({ ruta: '/salud' }));
    expect(r.statusCode).toBe(200);
    expect(JSON.parse(r.body)).toEqual({ estado: 'ok' });
  });

  it.each(['/local/auth/login', '/local/auth/registro'])(
    'R2.9 R17.6 %s no es una ruta pública en Lambda: sin claims responde 401, nunca un token',
    async (ruta) => {
      const { handler: h } = await import('../src/lambda');
      const r = await h(eventoV2({ metodo: 'POST', ruta, body: '{"correo":"a@ug.demo.test","contrasena":"claveprueba1"}' }));
      expect(r.statusCode).toBe(401);
      expect(JSON.parse(r.body)).toMatchObject({ codigo: 'NO_AUTENTICADO' });
    },
  );

  it('R16.3 falta PASATE_ORIGEN_WEB: el arranque falla con un mensaje claro', async () => {
    vi.stubEnv('PASATE_ORIGEN_WEB', '');
    await expect(import('../src/lambda')).rejects.toThrow(/Falta la variable de entorno PASATE_ORIGEN_WEB/);
  });
});

describe('Grafo de importaciones del handler de Lambda', () => {
  const entrada = (ruta: string) => fileURLToPath(new URL(ruta, import.meta.url));

  async function entradasDelBundle(archivo: string): Promise<string[]> {
    // Como NodejsFunction en Node 22: ESM, plataforma node y `@aws-sdk/*` fuera del bundle.
    const resultado = await build({
      entryPoints: [entrada(archivo)],
      bundle: true,
      write: false,
      metafile: true,
      platform: 'node',
      format: 'esm',
      target: 'node22',
      external: ['@aws-sdk/*'],
      logLevel: 'silent',
    });
    return Object.keys(resultado.metafile.inputs).map((p) => p.replaceAll('\\', '/'));
  }

  it('R17.6 R16.16 el bundle de lambda.ts no incluye la Identidad_Local ni @hono/node-server, y sí @pasate/core', async () => {
    const entradas = await entradasDelBundle('../src/lambda.ts');
    expect(entradas.some((p) => p.endsWith('api/src/lambda.ts'))).toBe(true);
    expect(entradas.filter((p) => /api\/src\/identidad\/local\.ts$/.test(p))).toEqual([]);
    expect(entradas.filter((p) => /api\/src\/local\.ts$/.test(p))).toEqual([]);
    expect(entradas.filter((p) => p.includes('@hono/node-server'))).toEqual([]);
    expect(entradas.some((p) => p.endsWith('api/src/identidad/apigw.ts'))).toBe(true);
    expect(entradas.some((p) => p.endsWith('core/src/elegibilidad.ts'))).toBe(true);
  });

  it('R17.6 control: el bundle del servidor local sí incluye la Identidad_Local y @hono/node-server', async () => {
    const entradas = await entradasDelBundle('../src/local.ts');
    expect(entradas.some((p) => /api\/src\/identidad\/local\.ts$/.test(p))).toBe(true);
    expect(entradas.some((p) => p.includes('@hono/node-server'))).toBe(true);
  });

  it('R17.6 identidad/apigw.ts no importa la Identidad_Local ni @hono/node-server', async () => {
    const entradas = await entradasDelBundle('../src/identidad/apigw.ts');
    expect(entradas.filter((p) => /identidad\/local\.ts$/.test(p) || p.includes('@hono/node-server'))).toEqual([]);
  });
});
