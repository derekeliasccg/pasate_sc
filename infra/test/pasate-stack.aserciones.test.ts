// Aserciones de CDK sobre PasateStack (Req. 18.9): seguridad, costo y observabilidad.
// Sintetiza en memoria, sin cuenta de AWS ni empaquetado con esbuild
// (`aws:cdk:bundling-stacks: []`), igual que la prueba de humo. La App se arma como en
// `bin/pasate.ts`: configuración leída del contexto y etiquetas con `aplicarEtiquetas`.
import { App, type CfnElement } from 'aws-cdk-lib';
import { Match, Template } from 'aws-cdk-lib/assertions';
import type { IConstruct } from 'constructs';
import { describe, expect, it } from 'vitest';
import { leerConfiguracion } from '../lib/configuracion';
import { aplicarEtiquetas } from '../lib/etiquetas';
import { LIMITE_RAFAGA, LIMITE_TASA_RPS, PasateStack, TOPE_REGISTROS } from '../lib/pasate-stack';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Json = any;
interface Recurso {
  Type: string;
  Properties?: Json;
  DeletionPolicy?: string;
  UpdateReplacePolicy?: string;
}
interface Sentencia {
  Sid?: string;
  Effect: string;
  Action: string | string[];
  Resource: Json;
  Condition?: Json;
}

const CORREO_ALERTAS = 'alertas-equipo@example.com';

function sintetizar(contexto: Record<string, unknown>) {
  const app = new App({ context: { 'aws:cdk:bundling-stacks': [], ...contexto } });
  const config = leerConfiguracion(app.node);
  const pila = new PasateStack(app, 'PasateStack', {
    env: { region: 'us-east-1' },
    entorno: config.entorno,
    alertEmail: config.alertEmail,
    presupuestoUsd: config.presupuestoUsd,
  });
  aplicarEtiquetas(app, config.entorno);
  return { pila, t: Template.fromStack(pila) };
}

// Una sola síntesis compartida por todo el archivo (salvo la prueba de contexto del presupuesto).
const { pila, t } = sintetizar({ entorno: 'prueba', alertEmail: CORREO_ALERTAS });
const recursos = t.toJSON().Resources as Record<string, Recurso>;

const deTipo = (tipo: string) => Object.entries(recursos).filter(([, r]) => r.Type === tipo);
/** Id lógico del único recurso de un tipo. */
function unicoDe(tipo: string): string {
  const ids = deTipo(tipo).map(([id]) => id);
  expect(ids, tipo).toHaveLength(1);
  return ids[0]!;
}
const idLogico = (c: IConstruct) => pila.getLogicalId((c.node.defaultChild ?? c) as CfnElement);
const lista = <T>(v: T | T[]): T[] => (Array.isArray(v) ? v : [v]);

const ID = {
  tabla: idLogico(pila.tabla),
  pool: idLogico(pila.userPool),
  cliente: idLogico(pila.cliente),
  api: idLogico(pila.api),
  app: idLogico(pila.appWeb),
  fnApi: idLogico(pila.funcionApi),
  fnPre: idLogico(pila.funcionPreRegistro),
  fnPost: idLogico(pila.funcionPostConfirmacion),
};
const FUNCIONES = [ID.fnApi, ID.fnPre, ID.fnPost];
const ARN_TABLA = { 'Fn::GetAtt': [ID.tabla, 'Arn'] };
const ARN_INDICES = { 'Fn::Join': ['', [ARN_TABLA, '/index/*']] };
const ORIGEN_WEB = { 'Fn::Join': ['', ['https://main.', { 'Fn::GetAtt': [ID.app, 'DefaultDomain'] }]] };

function rolDe(idFuncion: string): string {
  return recursos[idFuncion]!.Properties.Role['Fn::GetAtt'][0];
}
function grupoLogsDe(idFuncion: string): string {
  return recursos[idFuncion]!.Properties.LoggingConfig.LogGroup.Ref;
}
/** Todas las sentencias de las políticas asociadas al rol (inline en el rol o `AWS::IAM::Policy`). */
function sentenciasDe(idRol: string): Sentencia[] {
  const enlinea = (recursos[idRol]!.Properties.Policies ?? []).flatMap((p: Json) => p.PolicyDocument.Statement);
  const sueltas = deTipo('AWS::IAM::Policy')
    .filter(([, p]) => p.Properties.Roles.some((r: Json) => r.Ref === idRol))
    .flatMap(([, p]) => p.Properties.PolicyDocument.Statement);
  return [...enlinea, ...sueltas];
}
const sentenciasDynamo = (idRol: string) =>
  sentenciasDe(idRol).filter((s) => lista(s.Action).some((a) => a.startsWith('dynamodb:')));
const sentenciasLogs = (idRol: string) =>
  sentenciasDe(idRol).filter((s) => lista(s.Action).some((a) => a.startsWith('logs:')));

const MINUTOS_POR_UNIDAD: Record<string, number> = { seconds: 1 / 60, minutes: 1, hours: 60, days: 1440 };

describe('PasateStack: autorizador y rutas', () => {
  it('R16.4 el autorizador JWT usa el emisor del User Pool y el cliente web como audiencia', () => {
    t.resourceCountIs('AWS::ApiGatewayV2::Authorizer', 1);
    t.hasResourceProperties('AWS::ApiGatewayV2::Authorizer', {
      ApiId: { Ref: ID.api },
      AuthorizerType: 'JWT',
      IdentitySource: ['$request.header.Authorization'],
      JwtConfiguration: {
        Audience: [{ Ref: ID.cliente }],
        Issuer: { 'Fn::Join': ['', ['https://cognito-idp.us-east-1.amazonaws.com/', { Ref: ID.pool }]] },
      },
    });
  });

  it('R16.4 GET|POST|PUT /{proxy+} exigen JWT y solo GET /salud es pública; sin rutas ANY ni OPTIONS', () => {
    const idAutorizador = unicoDe('AWS::ApiGatewayV2::Authorizer');
    const rutas = deTipo('AWS::ApiGatewayV2::Route').map(([, r]) => r.Properties);
    expect(rutas.map((r) => r.RouteKey).sort()).toEqual(
      ['GET /salud', 'GET /{proxy+}', 'POST /{proxy+}', 'PUT /{proxy+}'].sort(),
    );
    for (const ruta of rutas) {
      expect(ruta.ApiId).toEqual({ Ref: ID.api });
      expect(ruta.RouteKey).not.toMatch(/^(ANY|OPTIONS) |^\$default$/);
      if (ruta.RouteKey === 'GET /salud') {
        expect(ruta.AuthorizationType).toBe('NONE');
        expect(ruta.AuthorizerId).toBeUndefined();
      } else {
        expect(ruta.AuthorizationType).toBe('JWT');
        expect(ruta.AuthorizerId).toEqual({ Ref: idAutorizador });
      }
    }
    // Todas las rutas van a la misma integración proxy con la Lambda de la API.
    t.resourceCountIs('AWS::ApiGatewayV2::Integration', 1);
    t.hasResourceProperties('AWS::ApiGatewayV2::Integration', {
      IntegrationType: 'AWS_PROXY',
      IntegrationUri: { 'Fn::GetAtt': [ID.fnApi, 'Arn'] },
      PayloadFormatVersion: '2.0',
    });
  });

  it('R1.13 CORS solo admite el origen de Amplify, sin credenciales', () => {
    t.hasResourceProperties('AWS::ApiGatewayV2::Api', {
      ProtocolType: 'HTTP',
      CorsConfiguration: {
        AllowOrigins: [ORIGEN_WEB],
        AllowMethods: ['GET', 'POST', 'PUT', 'OPTIONS'],
        AllowHeaders: ['authorization', 'content-type'],
        ExposeHeaders: ['x-id-solicitud'],
      },
    });
    const cors = recursos[ID.api]!.Properties.CorsConfiguration;
    expect(cors.AllowOrigins).toHaveLength(1);
    expect(cors.AllowCredentials).not.toBe(true);
  });

  it('R16.8 la etapa $default limita la tasa a 20 rps con ráfaga de 40', () => {
    expect([LIMITE_TASA_RPS, LIMITE_RAFAGA]).toEqual([20, 40]);
    t.resourceCountIs('AWS::ApiGatewayV2::Stage', 1);
    t.hasResourceProperties('AWS::ApiGatewayV2::Stage', {
      ApiId: { Ref: ID.api },
      StageName: '$default',
      AutoDeploy: true,
      DefaultRouteSettings: { ThrottlingRateLimit: 20, ThrottlingBurstLimit: 40 },
    });
  });
});

describe('PasateStack: Almacen_Datos', () => {
  it('R16.6 la tabla es bajo demanda, con PK/SK, dos GSI con proyección ALL, cifrado propiedad de AWS y se elimina con la pila', () => {
    t.resourceCountIs('AWS::DynamoDB::GlobalTable', 1);
    t.resourceCountIs('AWS::DynamoDB::Table', 0);
    const gsi = (n: 1 | 2) => ({
      IndexName: `GSI${n}`,
      KeySchema: [
        { AttributeName: `GSI${n}PK`, KeyType: 'HASH' },
        { AttributeName: `GSI${n}SK`, KeyType: 'RANGE' },
      ],
      Projection: { ProjectionType: 'ALL' },
      WriteProvisionedThroughputSettings: Match.absent(),
    });
    t.hasResource('AWS::DynamoDB::GlobalTable', {
      DeletionPolicy: 'Delete',
      UpdateReplacePolicy: 'Delete',
      Properties: Match.objectLike({
        BillingMode: 'PAY_PER_REQUEST',
        KeySchema: [
          { AttributeName: 'PK', KeyType: 'HASH' },
          { AttributeName: 'SK', KeyType: 'RANGE' },
        ],
        GlobalSecondaryIndexes: [gsi(1), gsi(2)],
        WriteProvisionedThroughputSettings: Match.absent(),
        Replicas: [Match.objectLike({ Region: 'us-east-1', DeletionProtectionEnabled: false })],
      }),
    });
    // DynamoDB cifra siempre en reposo; `SSEEnabled: false` (o ausente) es la clave propiedad de
    // AWS, sin costo de KMS (design.md). Se descarta una clave KMS administrada o del cliente.
    const tabla = recursos[ID.tabla]!.Properties;
    const sse = tabla.SSESpecification;
    expect(sse === undefined || (sse.SSEEnabled === false && sse.SSEType === undefined)).toBe(true);
    for (const replica of tabla.Replicas) expect(replica.SSESpecification?.KMSMasterKeyId).toBeUndefined();
  });
});

describe('PasateStack: logs', () => {
  it('R16.9 todos los grupos de logs retienen 14 días y se eliminan con la pila', () => {
    const grupos = deTipo('AWS::Logs::LogGroup');
    expect(grupos).toHaveLength(4); // 3 funciones + access log de la API
    for (const [, g] of grupos) {
      expect(g.Properties.RetentionInDays).toBe(14);
      expect(g.DeletionPolicy).toBe('Delete');
      expect(g.UpdateReplacePolicy).toBe('Delete');
    }
  });

  it('R16.9 cada Lambda escribe en su propio grupo y el access log de la API usa otro', () => {
    const grupos = new Set(deTipo('AWS::Logs::LogGroup').map(([id]) => id));
    const deFunciones = FUNCIONES.map(grupoLogsDe);
    expect(new Set(deFunciones).size).toBe(3);
    for (const g of deFunciones) expect(grupos.has(g)).toBe(true);

    const etapa = deTipo('AWS::ApiGatewayV2::Stage')[0]![1].Properties;
    const [idAcceso] = etapa.AccessLogSettings.DestinationArn['Fn::GetAtt'];
    expect(grupos.has(idAcceso)).toBe(true);
    expect(deFunciones).not.toContain(idAcceso);
  });

  it('R16.10 el access log de la API no registra IP, identidad ni claims', () => {
    const etapa = deTipo('AWS::ApiGatewayV2::Stage')[0]![1].Properties;
    const formato: string = etapa.AccessLogSettings.Format;
    expect(Object.keys(JSON.parse(formato))).toContain('requestId');
    expect(formato).not.toMatch(/sourceIp|\bip\b|\$context\.identity|claims|userAgent|user-agent/i);
  });
});

describe('PasateStack: IAM por función', () => {
  // Solo las acciones que usa la API hoy. `dynamodb:Scan` se añadirá con GET /indicadores (tarea 11.5).
  const PERMITIDAS_API = [
    'dynamodb:GetItem',
    'dynamodb:BatchGetItem',
    'dynamodb:Query',
    'dynamodb:PutItem',
    'dynamodb:UpdateItem',
  ];

  it('R16.7 cada función tiene un rol propio de Lambda, sin políticas administradas', () => {
    t.resourceCountIs('AWS::IAM::Role', 3);
    const roles = FUNCIONES.map(rolDe);
    expect(new Set(roles).size).toBe(3);
    for (const idRol of roles) {
      const rol = recursos[idRol]!;
      expect(rol.Type).toBe('AWS::IAM::Role');
      expect(rol.Properties.ManagedPolicyArns).toBeUndefined();
      expect(rol.Properties.AssumeRolePolicyDocument.Statement).toEqual([
        { Action: 'sts:AssumeRole', Effect: 'Allow', Principal: { Service: 'lambda.amazonaws.com' } },
      ]);
    }
  });

  it('R16.7 ninguna sentencia IAM usa comodines en Action ni en Resource', () => {
    // No hay excepciones: los roles son propios y CDK no agrega permisos con `*` en esta pila.
    const todas = deTipo('AWS::IAM::Policy').flatMap(([, p]) => p.Properties.PolicyDocument.Statement as Sentencia[]);
    expect(todas.length).toBeGreaterThan(0);
    for (const s of todas) {
      expect(s.Effect).toBe('Allow');
      for (const a of lista(s.Action)) expect(a === '*' || a.endsWith(':*')).toBe(false);
      for (const r of lista(s.Resource)) expect(r).not.toBe('*');
    }
  });

  it('R16.7 la API solo usa las acciones de DynamoDB permitidas sobre la tabla y sus índices', () => {
    const sentencias = sentenciasDynamo(rolDe(ID.fnApi));
    expect(sentencias).toHaveLength(1);
    const [s] = sentencias;
    const acciones = lista(s!.Action);
    expect([...acciones].sort()).toEqual([...PERMITIDAS_API].sort());
    expect(acciones).not.toContain('dynamodb:DeleteItem');
    expect(acciones).not.toContain('dynamodb:Scan');
    expect(lista(s!.Resource)).toEqual([ARN_TABLA, ARN_INDICES]);
  });

  it('R16.7 R2.13 el pre-registro solo actualiza el contador COUNTER#REGISTROS', () => {
    const sentencias = sentenciasDynamo(rolDe(ID.fnPre));
    expect(sentencias).toEqual([
      {
        Sid: 'ReservarPlazaRegistro',
        Effect: 'Allow',
        Action: 'dynamodb:UpdateItem',
        Resource: ARN_TABLA,
        Condition: { 'ForAllValues:StringEquals': { 'dynamodb:LeadingKeys': ['COUNTER#REGISTROS'] } },
      },
    ]);
  });

  it('R16.7 la post-confirmación solo crea ítems USER#* con PutItem', () => {
    const sentencias = sentenciasDynamo(rolDe(ID.fnPost));
    expect(sentencias).toEqual([
      {
        Sid: 'CrearRegistroCuenta',
        Effect: 'Allow',
        Action: 'dynamodb:PutItem',
        Resource: ARN_TABLA,
        Condition: { 'ForAllValues:StringLike': { 'dynamodb:LeadingKeys': ['USER#*'] } },
      },
    ]);
  });

  it('R16.7 cada rol solo escribe logs en el grupo de su función y no tiene otros permisos', () => {
    for (const idFuncion of FUNCIONES) {
      const idRol = rolDe(idFuncion);
      expect(sentenciasLogs(idRol)).toEqual([
        {
          Sid: 'EscribirLogs',
          Effect: 'Allow',
          Action: ['logs:CreateLogStream', 'logs:PutLogEvents'],
          Resource: { 'Fn::GetAtt': [grupoLogsDe(idFuncion), 'Arn'] },
        },
      ]);
      // Solo hay sentencias de logs y de DynamoDB.
      expect(sentenciasDe(idRol)).toHaveLength(sentenciasLogs(idRol).length + sentenciasDynamo(idRol).length);
    }
  });
});

describe('PasateStack: Servicio_Identidad', () => {
  it('R16.5 R2.7 el User Pool exige 10 caracteres con minúscula y número, plan Lite, sin recuperación y con los disparadores', () => {
    t.resourceCountIs('AWS::Cognito::UserPool', 1);
    t.hasResource('AWS::Cognito::UserPool', {
      DeletionPolicy: 'Delete',
      Properties: Match.objectLike({
        Policies: {
          PasswordPolicy: {
            MinimumLength: 10,
            RequireLowercase: true,
            RequireNumbers: true,
            RequireUppercase: false,
            RequireSymbols: false,
          },
        },
        UserPoolTier: 'LITE',
        // `AccountRecovery.NONE` de CDK: sin canales de autoservicio, solo un administrador.
        AccountRecoverySetting: { RecoveryMechanisms: [{ Name: 'admin_only', Priority: 1 }] },
        LambdaConfig: {
          PreSignUp: { 'Fn::GetAtt': [ID.fnPre, 'Arn'] },
          PostConfirmation: { 'Fn::GetAtt': [ID.fnPost, 'Arn'] },
        },
        DeletionProtection: 'INACTIVE',
        MfaConfiguration: 'OFF',
        AdminCreateUserConfig: { AllowAdminCreateUserOnly: false },
        AutoVerifiedAttributes: [],
        UsernameAttributes: ['email'],
        UserPoolAddOns: Match.absent(),
      }),
    });
    for (const idFn of [ID.fnPre, ID.fnPost]) {
      t.hasResourceProperties('AWS::Lambda::Permission', {
        Action: 'lambda:InvokeFunction',
        FunctionName: { 'Fn::GetAtt': [idFn, 'Arn'] },
        Principal: 'cognito-idp.amazonaws.com',
        SourceArn: { 'Fn::GetAtt': [ID.pool, 'Arn'] },
      });
    }
  });

  it('R16.5 R1.2 el cliente es público, solo SRP, con revocación y prevención de errores de existencia', () => {
    t.resourceCountIs('AWS::Cognito::UserPoolClient', 1);
    const cliente = recursos[ID.cliente]!.Properties;
    expect(cliente.UserPoolId).toEqual({ Ref: ID.pool });
    expect(cliente.GenerateSecret).not.toBe(true);
    expect(cliente.ExplicitAuthFlows).toEqual(expect.arrayContaining(['ALLOW_USER_SRP_AUTH', 'ALLOW_REFRESH_TOKEN_AUTH']));
    expect(cliente.ExplicitAuthFlows).not.toContain('ALLOW_USER_PASSWORD_AUTH');
    expect(cliente.ExplicitAuthFlows).not.toContain('ALLOW_ADMIN_USER_PASSWORD_AUTH');
    expect(cliente.PreventUserExistenceErrors).toBe('ENABLED');
    expect(cliente.EnableTokenRevocation).toBe(true);
    // Sin Hosted UI ni flujos OAuth (`disableOAuth`).
    expect(cliente.AllowedOAuthFlowsUserPoolClient).not.toBe(true);
    expect(cliente.AllowedOAuthFlows).toBeUndefined();
  });

  it('R1.1 el acceso y el ID valen 60 minutos y el refresco 8 horas', () => {
    const cliente = recursos[ID.cliente]!.Properties;
    const unidades = cliente.TokenValidityUnits;
    const minutos = (valor: number, unidad: string) => valor * MINUTOS_POR_UNIDAD[unidad]!;
    expect(minutos(cliente.AccessTokenValidity, unidades.AccessToken)).toBe(60);
    expect(minutos(cliente.IdTokenValidity, unidades.IdToken)).toBe(60);
    expect(minutos(cliente.RefreshTokenValidity, unidades.RefreshToken)).toBe(8 * 60);
  });

  it('R2.10 el cliente solo lee y escribe email, given_name y family_name', () => {
    const cliente = recursos[ID.cliente]!.Properties;
    const esperados = ['email', 'family_name', 'given_name'];
    expect([...cliente.ReadAttributes].sort()).toEqual(esperados);
    expect([...cliente.WriteAttributes].sort()).toEqual(esperados);
  });
});

describe('PasateStack: Amplify Hosting', () => {
  it('R16.11 las cabeceras de Amplify incluyen la CSP base sin incrustación, HSTS, nosniff, DENY y Referrer-Policy', () => {
    t.resourceCountIs('AWS::Amplify::App', 1);
    const app = recursos[ID.app]!.Properties;
    const cabeceras: string = app.CustomHeaders;
    expect(cabeceras).toContain("pattern: '**'");
    const valor = (clave: string) =>
      new RegExp(`key: '${clave}'\\n\\s+value: "([^"]*)"`).exec(cabeceras)?.[1];

    const csp = valor('Content-Security-Policy');
    expect(csp).toBeDefined();
    const directivas = csp!.split(';').map((d) => d.trim());
    expect(directivas).toEqual(
      expect.arrayContaining(["default-src 'self'", "frame-ancestors 'none'", "object-src 'none'"]),
    );
    expect(csp).not.toMatch(/unsafe-inline|unsafe-eval/);
    // Base documentada en pasate-stack.ts: la cabecera no puede nombrar la API sin un ciclo y admite
    // cualquier execute-api de la región. La restricción final a la API exacta la da el meta CSP del
    // build de la web: packages/web/src/csp.build.test.ts ("R16.11 en modo cognito el index.html
    // limita connect-src a la API exacta…") y scripts/lib/web-aws.test.ts (deploy-web no publica sin él).
    expect(directivas.find((d) => d.startsWith('connect-src'))).toBe(
      "connect-src 'self' https://*.execute-api.us-east-1.amazonaws.com https://cognito-idp.us-east-1.amazonaws.com",
    );
    expect(valor('Strict-Transport-Security')).toMatch(/^max-age=\d{8,}/);
    expect(valor('X-Content-Type-Options')).toBe('nosniff');
    expect(valor('X-Frame-Options')).toBe('DENY');
    expect(valor('Referrer-Policy')).toBe('strict-origin-when-cross-origin');
  });

  it('R7.11 la regla SPA reescribe las rutas sin extensión a /index.html con 200', () => {
    t.hasResourceProperties('AWS::Amplify::App', {
      Platform: 'WEB',
      CustomRules: [Match.objectLike({ Target: '/index.html', Status: '200' })],
    });
    t.hasResourceProperties('AWS::Amplify::Branch', {
      AppId: { 'Fn::GetAtt': [ID.app, 'AppId'] },
      BranchName: 'main',
      EnableAutoBuild: false,
    });
  });
});

describe('PasateStack: costo y alarmas', () => {
  it('R16.12 el presupuesto mensual de costo es de 5 USD y avisa por correo al superar el 80 %', () => {
    t.resourceCountIs('AWS::Budgets::Budget', 1);
    t.hasResourceProperties('AWS::Budgets::Budget', {
      Budget: { BudgetType: 'COST', TimeUnit: 'MONTHLY', BudgetLimit: { Amount: 5, Unit: 'USD' } },
      NotificationsWithSubscribers: [
        {
          Notification: {
            NotificationType: 'ACTUAL',
            ComparisonOperator: 'GREATER_THAN',
            Threshold: 80,
            ThresholdType: 'PERCENTAGE',
          },
          Subscribers: [{ SubscriptionType: 'EMAIL', Address: CORREO_ALERTAS }],
        },
      ],
    });
  });

  it('R16.12 el presupuesto no descuenta créditos ni reembolsos y cubre toda la cuenta', () => {
    const presupuestos = t.findResources('AWS::Budgets::Budget');
    const [presupuesto] = Object.values(presupuestos);
    const budget = presupuesto?.Properties?.Budget;
    expect(budget?.CostTypes).toEqual({ IncludeCredit: false, IncludeRefund: false });
    expect(budget?.CostFilters).toBeUndefined();
    expect(budget?.FilterExpression).toBeUndefined();
  });

  it('R16.12 R16.14 el monto sale del contexto presupuestoUsd y el entorno por defecto es demo', () => {
    const otra = sintetizar({ presupuestoUsd: '7', alertEmail: CORREO_ALERTAS });
    otra.t.hasResourceProperties('AWS::Budgets::Budget', {
      Budget: Match.objectLike({ BudgetLimit: { Amount: 7, Unit: 'USD' } }),
    });
    otra.t.hasResourceProperties('AWS::SNS::Topic', {
      Tags: Match.arrayWith([{ Key: 'Entorno', Value: 'demo' }]),
    });
  });

  it('R16.13 hay alarmas de 5xx de la API y de Errors de las 3 Lambdas hacia el tópico de alertas', () => {
    const alarmas = deTipo('AWS::CloudWatch::Alarm').map(([, a]) => a.Properties);
    expect(alarmas.length).toBeLessThanOrEqual(10);
    expect(alarmas).toHaveLength(4);
    const idTema = unicoDe('AWS::SNS::Topic');
    for (const a of alarmas) {
      expect(a).toMatchObject({
        Threshold: 1,
        Period: 300,
        EvaluationPeriods: 1,
        Statistic: 'Sum',
        ComparisonOperator: 'GreaterThanOrEqualToThreshold',
        TreatMissingData: 'notBreaching',
        AlarmActions: [{ Ref: idTema }],
      });
    }
    expect(alarmas.filter((a) => a.Namespace === 'AWS/ApiGateway')).toEqual([
      expect.objectContaining({
        MetricName: '5xx',
        Dimensions: [
          { Name: 'ApiId', Value: { Ref: ID.api } },
          { Name: 'Stage', Value: '$default' },
        ],
      }),
    ]);
    const vigiladas = alarmas
      .filter((a) => a.Namespace === 'AWS/Lambda' && a.MetricName === 'Errors')
      .map((a) => a.Dimensions[0].Value.Ref)
      .sort();
    expect(vigiladas).toEqual([...FUNCIONES].sort());
  });

  it('R16.13 el tópico de alertas envía correo a alertEmail', () => {
    t.resourceCountIs('AWS::SNS::Topic', 1);
    t.resourceCountIs('AWS::SNS::Subscription', 1);
    const idTema = unicoDe('AWS::SNS::Topic');
    t.hasResourceProperties('AWS::SNS::Subscription', {
      Protocol: 'email',
      Endpoint: CORREO_ALERTAS,
      TopicArn: { Ref: idTema },
    });
  });
});

describe('PasateStack: etiquetas y eliminación', () => {
  // Tipos que admiten etiquetas en CloudFormation y los que no (para notar un tipo nuevo).
  const ETIQUETABLES = [
    'AWS::DynamoDB::GlobalTable',
    'AWS::Cognito::UserPool',
    'AWS::Lambda::Function',
    'AWS::IAM::Role',
    'AWS::Logs::LogGroup',
    'AWS::ApiGatewayV2::Api',
    'AWS::ApiGatewayV2::Stage',
    'AWS::Amplify::App',
    'AWS::Amplify::Branch',
    'AWS::SNS::Topic',
    'AWS::CloudWatch::Alarm',
    'AWS::Budgets::Budget',
  ];
  const NO_ETIQUETABLES = [
    'AWS::IAM::Policy',
    'AWS::Lambda::Permission',
    'AWS::Cognito::UserPoolClient',
    'AWS::ApiGatewayV2::Route',
    'AWS::ApiGatewayV2::Integration',
    'AWS::ApiGatewayV2::Authorizer',
    'AWS::SNS::Subscription',
    'AWS::CDK::Metadata',
  ];
  const aMapa = (pares: { Key: string; Value: string }[] | undefined) =>
    pares && Object.fromEntries(pares.map((p) => [p.Key, p.Value]));
  function etiquetas(r: Recurso): Record<string, string> | undefined {
    const p = r.Properties ?? {};
    if (r.Type === 'AWS::DynamoDB::GlobalTable') return aMapa(p.Replicas?.[0]?.Tags);
    if (r.Type === 'AWS::Cognito::UserPool') return p.UserPoolTags;
    if (r.Type === 'AWS::Budgets::Budget') return aMapa(p.ResourceTags);
    return Array.isArray(p.Tags) ? aMapa(p.Tags) : p.Tags;
  }

  it('R16.14 todos los recursos etiquetables llevan Proyecto=Pasate y Entorno del contexto', () => {
    const tipos = new Set(Object.values(recursos).map((r) => r.Type));
    for (const tipo of tipos) expect([...ETIQUETABLES, ...NO_ETIQUETABLES]).toContain(tipo);
    for (const tipo of ETIQUETABLES) {
      const deEste = deTipo(tipo);
      expect(deEste.length, tipo).toBeGreaterThan(0);
      for (const [id, r] of deEste) {
        expect(etiquetas(r), id).toMatchObject({ Proyecto: 'Pasate', Entorno: 'prueba' });
      }
    }
  });

  it('R16.15 ningún recurso se retiene al eliminar la pila y no hay protección de terminación', () => {
    for (const [id, r] of Object.entries(recursos)) {
      for (const politica of [r.DeletionPolicy, r.UpdateReplacePolicy]) {
        expect(['Retain', 'RetainExceptOnUpdate', 'Snapshot'], id).not.toContain(politica);
      }
    }
    expect(pila.terminationProtection).toBe(false);
  });
});

describe('PasateStack: funciones Lambda', () => {
  it('R16.16 las 3 funciones usan Node.js 22 en arm64 con la memoria y el tiempo esperados', () => {
    t.resourceCountIs('AWS::Lambda::Function', 3);
    const esperado = { [ID.fnApi]: [512, 10], [ID.fnPre]: [256, 5], [ID.fnPost]: [256, 5] };
    for (const id of FUNCIONES) {
      const f = recursos[id]!.Properties;
      expect(f).toMatchObject({ Runtime: 'nodejs22.x', Architectures: ['arm64'], Handler: 'index.handler' });
      expect([f.MemorySize, f.Timeout]).toEqual(esperado[id]);
    }
  });

  it('R16.16 R17.6 la API recibe tabla, cliente, origen y la identidad de Cognito', () => {
    expect(recursos[ID.fnApi]!.Properties.Environment.Variables).toEqual({
      PASATE_TABLA: { Ref: ID.tabla },
      PASATE_CLIENTE_ID: { Ref: ID.cliente },
      PASATE_ORIGEN_WEB: ORIGEN_WEB,
      PASATE_ENTORNO: 'aws',
      PASATE_IDENTIDAD: 'cognito',
    });
  });

  it('R16.16 R2.13 los disparadores reciben solo la tabla y el Tope_Registros', () => {
    for (const id of [ID.fnPre, ID.fnPost]) {
      expect(recursos[id]!.Properties.Environment.Variables).toEqual({
        PASATE_TABLA: { Ref: ID.tabla },
        PASATE_TOPE_REGISTROS: String(TOPE_REGISTROS),
      });
    }
  });

  it('R17.4 ninguna variable de entorno parece un secreto', () => {
    for (const id of FUNCIONES) {
      const variables: Record<string, unknown> = recursos[id]!.Properties.Environment.Variables;
      for (const [nombre, valor] of Object.entries(variables)) {
        expect(nombre).not.toMatch(/SECRET|PASSWORD|CONTRASE|CLAVE|TOKEN|KEY|CREDENCIAL/i);
        if (typeof valor === 'string') expect(valor).not.toMatch(/^AKIA|^ASIA|-----BEGIN/);
      }
    }
  });
});

describe('PasateStack: salidas', () => {
  it('R19.5 expone las salidas que usan los scripts de despliegue y la web', () => {
    t.hasOutput('ApiUrl', { Value: { 'Fn::GetAtt': [ID.api, 'ApiEndpoint'] } });
    t.hasOutput('UserPoolId', { Value: { Ref: ID.pool } });
    t.hasOutput('UserPoolClientId', { Value: { Ref: ID.cliente } });
    t.hasOutput('AmplifyAppId', { Value: { 'Fn::GetAtt': [ID.app, 'AppId'] } });
    t.hasOutput('WebUrl', { Value: ORIGEN_WEB });
    t.hasOutput('TableName', { Value: { Ref: ID.tabla } });
    t.hasOutput('Region', { Value: 'us-east-1' });
  });
});
