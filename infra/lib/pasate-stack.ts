// PasateStack: toda la Infraestructura_AWS de Pásate en una pila (Req. 16.1).
//
// Dependencias entre recursos y cómo se evitan los ciclos:
// - User Pool → disparadores (pre-registro y post-confirmación). Los disparadores no reciben el id
//   del pool ni del cliente; solo la tabla. El permiso de invocación de Cognito depende del pool,
//   y el pool de las funciones, sin ciclo.
// - Lambda de la API → cliente del pool (`PASATE_CLIENTE_ID`) y app de Amplify (`PASATE_ORIGEN_WEB`).
// - HTTP API → app de Amplify (CORS con el origen exacto `https://main.<appId>.amplifyapp.com`).
// - App de Amplify → NO depende de la HTTP API: si la cabecera CSP llevara la URL exacta de la API
//   habría un ciclo (Api → App por CORS, App → Api por CSP). Por eso la cabecera es la base y su
//   `connect-src` admite `https://*.execute-api.<región>.amazonaws.com`. La restricción final la da
//   el `<meta http-equiv="Content-Security-Policy">` que el build de la web inserta en `index.html`
//   con la ApiUrl exacta (packages/web/src/csp.ts; deploy-web no publica sin él): el navegador
//   exige ambas políticas, así que la `connect-src` efectiva es `'self'`, esta API y Cognito.
//   `frame-ancestors` no funciona en un meta y queda solo aquí. CORS (Req. 1.13) usa el origen exacto.
import { fileURLToPath } from 'node:url';
import {
  CfnOutput,
  Duration,
  Fn,
  RemovalPolicy,
  Stack,
  type StackProps,
  aws_amplify as amplify,
  aws_apigateway as apigw,
  aws_apigatewayv2 as apigwv2,
  aws_apigatewayv2_authorizers as autorizadores,
  aws_apigatewayv2_integrations as integraciones,
  aws_budgets as budgets,
  aws_cloudwatch as cloudwatch,
  aws_cloudwatch_actions as accionesCw,
  aws_cognito as cognito,
  aws_dynamodb as dynamodb,
  aws_iam as iam,
  aws_lambda as lambda,
  aws_lambda_nodejs as nodejs,
  aws_logs as logs,
  aws_sns as sns,
  aws_sns_subscriptions as suscripciones,
} from 'aws-cdk-lib';
import type { Construct } from 'constructs';
import { definicionTabla } from '@pasate/api/tabla';
import type { ConfiguracionPasate } from './configuracion';

/** Rama única de Amplify Hosting; su origen es `https://main.<appId>.amplifyapp.com`. */
export const RAMA_WEB = 'main';
/** Throttling de la etapa `$default` de la HTTP API (Req. 16.8). */
export const LIMITE_TASA_RPS = 20;
export const LIMITE_RAFAGA = 40;
/** Tope de Cuentas creadas por registro (Req. 2.13). */
export const TOPE_REGISTROS = 300;
/** Retención de todos los grupos de logs (Req. 16.9). */
export const RETENCION_LOGS = logs.RetentionDays.TWO_WEEKS;

const RAIZ = fileURLToPath(new URL('../../', import.meta.url));
const FUENTES_API = fileURLToPath(new URL('../../packages/api/src/', import.meta.url));

/**
 * Regla SPA de Amplify: toda ruta sin extensión de archivo estático sirve `/index.html` con 200,
 * para que React Router resuelva `/eventos/:id` al abrir un enlace compartido (Req. 7.11).
 */
export const REGLA_SPA = {
  source: '</^[^.]+$|\\.(?!(css|gif|ico|jpg|js|png|txt|svg|woff|woff2|ttf|map|json|webp)$)([^.]+$)/>',
  target: '/index.html',
  status: '200',
} as const;

/**
 * Content-Security-Policy base de la web (Req. 16.11). Ver el comentario inicial: el meta del
 * build restringe `connect-src` a la API exacta.
 */
export function politicaContenido(region: string): string {
  return [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self'",
    "img-src 'self' data:",
    `connect-src 'self' https://*.execute-api.${region}.amazonaws.com https://cognito-idp.${region}.amazonaws.com`,
    "frame-ancestors 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "object-src 'none'",
  ].join('; ');
}

/** `customHeaders` de Amplify Hosting en YAML, para todas las rutas. */
export function cabecerasSeguridad(region: string): string {
  const cabeceras: [string, string][] = [
    ['Content-Security-Policy', politicaContenido(region)],
    ['Strict-Transport-Security', 'max-age=31536000; includeSubDomains'],
    ['X-Content-Type-Options', 'nosniff'],
    ['X-Frame-Options', 'DENY'],
    ['Referrer-Policy', 'strict-origin-when-cross-origin'],
  ];
  const lineas = cabeceras.map(([clave, valor]) => `      - key: '${clave}'\n        value: "${valor}"`);
  return ['customHeaders:', "  - pattern: '**'", '    headers:', ...lineas].join('\n') + '\n';
}

export interface PasateStackProps extends StackProps, Omit<ConfiguracionPasate, 'alertEmailEsMarcador'> {}

interface OpcionesFuncion {
  entrada: string;
  memoria: number;
  tiempo: Duration;
  entorno: Record<string, string>;
  descripcion: string;
}

export class PasateStack extends Stack {
  readonly tabla: dynamodb.TableV2;
  readonly userPool: cognito.UserPool;
  readonly cliente: cognito.UserPoolClient;
  readonly funcionApi: nodejs.NodejsFunction;
  readonly funcionPreRegistro: nodejs.NodejsFunction;
  readonly funcionPostConfirmacion: nodejs.NodejsFunction;
  readonly api: apigwv2.HttpApi;
  readonly appWeb: amplify.CfnApp;

  constructor(scope: Construct, id: string, props: PasateStackProps) {
    super(scope, id, { description: 'Pásate: demo de reservas entre universidades (Semana CIAP)', ...props });

    // ---------- Almacen_Datos (Req. 16.6) ----------
    // La misma definición que crea la tabla en DynamoDB Local (`@pasate/api/tabla`), para que
    // claves e índices no diverjan. PITR desactivado: es una demo que se restablece con el seed y
    // la copia continua cobra por GB al mes.
    const definicion = definicionTabla('Pasate');
    const atributo = (nombre: string): dynamodb.Attribute => ({ name: nombre, type: dynamodb.AttributeType.STRING });
    const claveDe = (esquema: { AttributeName?: string; KeyType?: string }[] | undefined, tipo: 'HASH' | 'RANGE') => {
      const nombre = esquema?.find((k) => k.KeyType === tipo)?.AttributeName;
      if (!nombre) throw new Error(`La definición de la tabla no tiene clave ${tipo}.`);
      return atributo(nombre);
    };
    this.tabla = new dynamodb.TableV2(this, 'Pasate', {
      partitionKey: claveDe(definicion.KeySchema, 'HASH'),
      sortKey: claveDe(definicion.KeySchema, 'RANGE'),
      billing: dynamodb.Billing.onDemand(),
      encryption: dynamodb.TableEncryptionV2.dynamoOwnedKey(),
      pointInTimeRecoverySpecification: { pointInTimeRecoveryEnabled: false },
      deletionProtection: false,
      removalPolicy: RemovalPolicy.DESTROY,
      globalSecondaryIndexes: (definicion.GlobalSecondaryIndexes ?? []).map((gsi) => ({
        indexName: gsi.IndexName!,
        partitionKey: claveDe(gsi.KeySchema, 'HASH'),
        sortKey: claveDe(gsi.KeySchema, 'RANGE'),
        projectionType: dynamodb.ProjectionType.ALL,
      })),
    });
    const recursosTabla = [this.tabla.tableArn, `${this.tabla.tableArn}/index/*`];

    // ---------- Disparadores de Cognito ----------
    const entornoDisparadores = {
      PASATE_TABLA: this.tabla.tableName,
      PASATE_TOPE_REGISTROS: String(TOPE_REGISTROS),
    };
    this.funcionPreRegistro = this.funcion('PreRegistro', {
      entrada: 'triggers/preRegistro.ts',
      memoria: 256,
      tiempo: Duration.seconds(5),
      entorno: entornoDisparadores,
      descripcion: 'Disparador_Preregistro: dominio demo y Tope_Registros',
    });
    // Solo reserva plazas con un UpdateItem condicional sobre el contador de registros (Req. 2.13, 16.7).
    this.funcionPreRegistro.addToRolePolicy(
      new iam.PolicyStatement({
        sid: 'ReservarPlazaRegistro',
        actions: ['dynamodb:UpdateItem'],
        resources: [this.tabla.tableArn],
        conditions: { 'ForAllValues:StringEquals': { 'dynamodb:LeadingKeys': ['COUNTER#REGISTROS'] } },
      }),
    );

    this.funcionPostConfirmacion = this.funcion('PostConfirmacion', {
      entrada: 'triggers/postConfirmacion.ts',
      memoria: 256,
      tiempo: Duration.seconds(5),
      entorno: entornoDisparadores,
      descripcion: 'Disparador_Postconfirmacion: crea el Registro_Cuenta',
    });
    // Solo el PutItem condicional de USER#sub; el contador ya no se toca aquí (Req. 16.7).
    this.funcionPostConfirmacion.addToRolePolicy(
      new iam.PolicyStatement({
        sid: 'CrearRegistroCuenta',
        actions: ['dynamodb:PutItem'],
        resources: [this.tabla.tableArn],
        conditions: { 'ForAllValues:StringLike': { 'dynamodb:LeadingKeys': ['USER#*'] } },
      }),
    );

    // ---------- Servicio_Identidad (Req. 1.1, 1.2, 2.7, 2.10, 16.5) ----------
    this.userPool = new cognito.UserPool(this, 'Usuarios', {
      selfSignUpEnabled: true,
      signInAliases: { email: true },
      signInCaseSensitive: false,
      // El pre-registro autoconfirma: Cognito no verifica ni envía correos.
      autoVerify: { email: false, phone: false },
      standardAttributes: {
        email: { required: true, mutable: true },
        givenName: { required: true, mutable: true },
        familyName: { required: true, mutable: true },
      },
      passwordPolicy: {
        minLength: 10,
        requireLowercase: true,
        requireDigits: true,
        requireUppercase: false,
        requireSymbols: false,
      },
      mfa: cognito.Mfa.OFF,
      accountRecovery: cognito.AccountRecovery.NONE,
      featurePlan: cognito.FeaturePlan.LITE,
      lambdaTriggers: {
        preSignUp: this.funcionPreRegistro,
        postConfirmation: this.funcionPostConfirmacion,
      },
      deletionProtection: false,
      removalPolicy: RemovalPolicy.DESTROY,
    });

    const atributosCliente = new cognito.ClientAttributes().withStandardAttributes({
      email: true,
      givenName: true,
      familyName: true,
    });
    this.cliente = this.userPool.addClient('Web', {
      generateSecret: false,
      authFlows: { userSrp: true },
      // Solo SRP desde la SPA: sin Hosted UI ni flujos OAuth.
      disableOAuth: true,
      preventUserExistenceErrors: true,
      enableTokenRevocation: true,
      accessTokenValidity: Duration.minutes(60),
      idTokenValidity: Duration.minutes(60),
      refreshTokenValidity: Duration.hours(8),
      readAttributes: atributosCliente,
      writeAttributes: atributosCliente,
    });

    // ---------- Amplify Hosting (Req. 16.2, 16.11) ----------
    // Sin repositorio: la web se publica con `create-deployment` (scripts/deploy-web.ts).
    this.appWeb = new amplify.CfnApp(this, 'Web', {
      name: `pasate-web-${props.entorno}`,
      platform: 'WEB',
      customRules: [REGLA_SPA],
      customHeaders: cabecerasSeguridad(this.region),
    });
    const ramaWeb = new amplify.CfnBranch(this, 'RamaWeb', {
      appId: this.appWeb.attrAppId,
      branchName: RAMA_WEB,
      stage: 'PRODUCTION',
      enableAutoBuild: false,
    });
    const origenWeb = Fn.join('', [`https://${RAMA_WEB}.`, this.appWeb.attrDefaultDomain]);

    // ---------- Lambda de la API (Req. 16.3, 16.16) ----------
    this.funcionApi = this.funcion('Api', {
      entrada: 'lambda.ts',
      memoria: 512,
      tiempo: Duration.seconds(10),
      entorno: {
        PASATE_TABLA: this.tabla.tableName,
        PASATE_CLIENTE_ID: this.cliente.userPoolClientId,
        PASATE_ORIGEN_WEB: origenWeb,
        PASATE_ENTORNO: 'aws',
        PASATE_IDENTIDAD: 'cognito',
      },
      descripcion: 'Pasate_API (Hono) detrás de API Gateway HTTP API',
    });
    // Solo las acciones que usa la API hoy (Req. 16.7): sin DeleteItem ni DescribeTable, porque la
    // API no borra ítems, y sin `Scan`, que se añadirá con `GET /indicadores` (tarea 11.5). Las
    // transacciones se autorizan con las acciones de cada operación (Put/Update).
    this.funcionApi.addToRolePolicy(
      new iam.PolicyStatement({
        sid: 'DatosPasate',
        actions: [
          'dynamodb:GetItem',
          'dynamodb:BatchGetItem',
          'dynamodb:Query',
          'dynamodb:PutItem',
          'dynamodb:UpdateItem',
        ],
        resources: recursosTabla,
      }),
    );

    // ---------- HTTP API (Req. 1.4, 1.11, 1.13, 16.4, 16.8, 16.9) ----------
    const autorizador = new autorizadores.HttpJwtAuthorizer(
      'Cognito',
      `https://cognito-idp.${this.region}.amazonaws.com/${this.userPool.userPoolId}`,
      { jwtAudience: [this.cliente.userPoolClientId], identitySource: ['$request.header.Authorization'] },
    );
    this.api = new apigwv2.HttpApi(this, 'HttpApi', {
      apiName: 'pasate-api',
      description: 'Pasate_API',
      createDefaultStage: false,
      defaultAuthorizer: autorizador,
      corsPreflight: {
        allowOrigins: [origenWeb],
        allowMethods: [
          apigwv2.CorsHttpMethod.GET,
          apigwv2.CorsHttpMethod.POST,
          apigwv2.CorsHttpMethod.PUT,
          apigwv2.CorsHttpMethod.OPTIONS,
        ],
        allowHeaders: ['authorization', 'content-type'],
        exposeHeaders: ['x-id-solicitud'],
        maxAge: Duration.hours(1),
        allowCredentials: false,
      },
    });
    const integracion = new integraciones.HttpLambdaIntegration('Lambda', this.funcionApi, {
      payloadFormatVersion: apigwv2.PayloadFormatVersion.VERSION_2_0,
    });
    this.api.addRoutes({
      path: '/salud',
      methods: [apigwv2.HttpMethod.GET],
      integration: integracion,
      authorizer: new apigwv2.HttpNoneAuthorizer(),
    });
    // Métodos explícitos en vez de ANY: una ruta ANY con autorizador también capturaría las
    // solicitudes previas OPTIONS; así las contesta siempre la configuración CORS de API Gateway.
    this.api.addRoutes({
      path: '/{proxy+}',
      methods: [apigwv2.HttpMethod.GET, apigwv2.HttpMethod.POST, apigwv2.HttpMethod.PUT],
      integration: integracion,
    });

    const logsAcceso = new logs.LogGroup(this, 'LogsAccesoApi', {
      retention: RETENCION_LOGS,
      removalPolicy: RemovalPolicy.DESTROY,
    });
    // Sin IP de origen, cabeceras ni identidad (Req. 16.10).
    const formatoAcceso = apigw.AccessLogFormat.custom(
      JSON.stringify({
        requestId: '$context.requestId',
        routeKey: '$context.routeKey',
        status: '$context.status',
        responseLatency: '$context.responseLatency',
        integrationError: '$context.integrationErrorMessage',
        authorizerError: '$context.authorizer.error',
      }),
    );
    const etapa = new apigwv2.HttpStage(this, 'EtapaPorDefecto', {
      httpApi: this.api,
      stageName: '$default',
      autoDeploy: true,
      throttle: { rateLimit: LIMITE_TASA_RPS, burstLimit: LIMITE_RAFAGA },
      accessLogSettings: { destination: new apigwv2.LogGroupLogDestination(logsAcceso), format: formatoAcceso },
    });

    // ---------- Alarmas y presupuesto (Req. 16.12, 16.13) ----------
    const temaAlertas = new sns.Topic(this, 'Alertas', { displayName: 'Pasate alertas' });
    temaAlertas.addSubscription(new suscripciones.EmailSubscription(props.alertEmail));
    const accion = new accionesCw.SnsAction(temaAlertas);
    const alarma = (id: string, metrica: cloudwatch.IMetric, descripcion: string) => {
      const a = new cloudwatch.Alarm(this, id, {
        metric: metrica,
        threshold: 1,
        evaluationPeriods: 1,
        comparisonOperator: cloudwatch.ComparisonOperator.GREATER_THAN_OR_EQUAL_TO_THRESHOLD,
        treatMissingData: cloudwatch.TreatMissingData.NOT_BREACHING,
        alarmDescription: descripcion,
      });
      a.addAlarmAction(accion);
      return a;
    };
    const cada5Min = { period: Duration.minutes(5), statistic: cloudwatch.Stats.SUM };
    alarma('Alarma5xxApi', etapa.metricServerError(cada5Min), 'La Pasate_API devolvió respuestas 5xx en 5 minutos.');
    alarma('AlarmaErroresApi', this.funcionApi.metricErrors(cada5Min), 'La Lambda de la API registró errores en 5 minutos.');
    alarma('AlarmaErroresPreRegistro', this.funcionPreRegistro.metricErrors(cada5Min), 'El Disparador_Preregistro registró errores en 5 minutos.');
    alarma('AlarmaErroresPostConfirmacion', this.funcionPostConfirmacion.metricErrors(cada5Min), 'El Disparador_Postconfirmacion registró errores en 5 minutos.');

    new budgets.CfnBudget(this, 'Presupuesto', {
      budget: {
        budgetType: 'COST',
        timeUnit: 'MONTHLY',
        budgetLimit: { amount: props.presupuestoUsd, unit: 'USD' },
        // Los créditos y reembolsos no descuentan el gasto: la alerta salta por el consumo real
        // aunque la cuenta tenga créditos. El presupuesto cubre toda la cuenta (sin filtro).
        costTypes: { includeCredit: false, includeRefund: false },
      },
      notificationsWithSubscribers: [
        {
          notification: {
            notificationType: 'ACTUAL',
            comparisonOperator: 'GREATER_THAN',
            threshold: 80,
            thresholdType: 'PERCENTAGE',
          },
          subscribers: [{ subscriptionType: 'EMAIL', address: props.alertEmail }],
        },
      ],
    });

    // ---------- Salidas ----------
    new CfnOutput(this, 'ApiUrl', { value: this.api.apiEndpoint });
    new CfnOutput(this, 'UserPoolId', { value: this.userPool.userPoolId });
    new CfnOutput(this, 'UserPoolClientId', { value: this.cliente.userPoolClientId });
    new CfnOutput(this, 'AmplifyAppId', { value: this.appWeb.attrAppId });
    new CfnOutput(this, 'AmplifyBranch', { value: ramaWeb.branchName });
    new CfnOutput(this, 'WebUrl', { value: origenWeb });
    new CfnOutput(this, 'TableName', { value: this.tabla.tableName });
    new CfnOutput(this, 'Region', { value: this.region });
  }

  /**
   * Función Node.js 22 arm64 empaquetada con esbuild (local, sin Docker), con su grupo de logs de
   * 14 días y un rol propio que solo puede escribir en ese grupo; los permisos de DynamoDB se
   * agregan por función.
   */
  private funcion(id: string, o: OpcionesFuncion): nodejs.NodejsFunction {
    const grupoLogs = new logs.LogGroup(this, `Logs${id}`, {
      retention: RETENCION_LOGS,
      removalPolicy: RemovalPolicy.DESTROY,
    });
    const rol = new iam.Role(this, `Rol${id}`, {
      assumedBy: new iam.ServicePrincipal('lambda.amazonaws.com'),
      description: `Rol de ejecución de ${id} (Pásate)`,
    });
    rol.addToPolicy(
      new iam.PolicyStatement({
        sid: 'EscribirLogs',
        actions: ['logs:CreateLogStream', 'logs:PutLogEvents'],
        resources: [grupoLogs.logGroupArn],
      }),
    );
    return new nodejs.NodejsFunction(this, id, {
      entry: `${FUENTES_API}${o.entrada}`,
      handler: 'handler',
      runtime: lambda.Runtime.NODEJS_22_X,
      architecture: lambda.Architecture.ARM_64,
      memorySize: o.memoria,
      timeout: o.tiempo,
      description: o.descripcion,
      environment: o.entorno,
      role: rol,
      logGroup: grupoLogs,
      projectRoot: RAIZ,
      depsLockFilePath: `${RAIZ}package-lock.json`,
      bundling: {
        format: nodejs.OutputFormat.ESM,
        target: 'node22',
        mainFields: ['module', 'main'],
        // Algunas dependencias CommonJS usan `require` dentro del bundle ESM.
        banner: "import { createRequire } from 'node:module';const require = createRequire(import.meta.url);",
        // El SDK v3 viene en el runtime de Node.js 22.
        externalModules: ['@aws-sdk/*'],
        minify: true,
        sourceMap: false,
        forceDockerBundling: false,
      },
    });
  }
}
