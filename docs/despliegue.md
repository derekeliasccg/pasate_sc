# Registro de despliegue en AWS

Registro del primer despliegue de Pásate (tarea 9.8), para repetirlo en tareas posteriores. Todo
cambio en AWS requiere la aprobación explícita del usuario (ver `.kiro/steering/pasate.md`).

- Fecha: 2026-12-22, hora de Guayaquil (UTC-5).
- Región: `us-east-1`. La CLI no tiene región por defecto, así que cada comando se ejecuta con
  `$env:AWS_REGION='us-east-1'`.
- Credenciales: cadena por defecto del SDK (`aws login`). Antes de cada paso que escribe se
  comprueba la cuenta con `aws sts get-caller-identity`.
- `.env` raíz: `PASATE_DEMO_PASSWORD` y `PASATE_ALERT_EMAIL`. Los scripts npm lo cargan con
  `--env-file-if-exists`. Sus valores no se versionan ni se imprimen.
- AWS CDK CLI 2.1151.0.

## Comandos usados

Desde la raíz del repositorio, salvo que se indique otra carpeta:

```powershell
$env:AWS_REGION = 'us-east-1'
aws sts get-caller-identity --query Account --output text   # cuenta esperada

# 1. Bootstrap de CDK, una sola vez por cuenta y región (desde infra/, política por defecto)
npx cdk bootstrap aws://<cuenta>/us-east-1

# 2. Pila (escribe infra/cdk-outputs.json, ignorado por git)
npm run deploy -- --require-approval never

# 3. Datos demo (9 Cuentas_Demo en Cognito y los ítems en DynamoDB)
npm run seed:aws

# 4. Web en Amplify Hosting (genera packages/web/.env.production.local, build, zip y despliegue)
npm run deploy:web

# 5. Prueba_Humo (termina con reset:aws)
npm run smoke
```

`--require-approval never` solo hace falta si no hay terminal interactiva para confirmar los
cambios de IAM. Para eliminar todo: `npm run destroy`, solo con aprobación explícita.

## Resultado

| Paso | Resultado |
|---|---|
| Bootstrap | Pila `CDKToolkit` en `CREATE_COMPLETE`; `/cdk-bootstrap/hnb659fds/version` = 34 |
| `npm run deploy` | `PasateStack` en `CREATE_COMPLETE` (41 recursos, 96 s de despliegue) |
| `npm run seed:aws` | 9 cuentas creadas en Cognito; 3 clubes, 9 cuentas, 4 eventos y 4 reservas demo (21 ítems con el contador) |
| `npm run deploy:web` | Trabajo 1 de Amplify en `SUCCEED`; zip de 184 KB |
| `npm run smoke` | Superada (detalle abajo) |

### Salidas de la pila

| Salida | Valor |
|---|---|
| `ApiUrl` | `https://i9bbz0zx4h.execute-api.us-east-1.amazonaws.com` |
| `WebUrl` | `https://main.d17s8katu3bin1.amplifyapp.com` |
| `UserPoolId` | `us-east-1_jSXHMKmgp` |
| `UserPoolClientId` | `1cl34n50di8emagu1svokhe555` |
| `AmplifyAppId` / `AmplifyBranch` | `d17s8katu3bin1` / `main` |
| `TableName` | `PasateStack-Pasate290E464F-1DKRYGGHFF5JF` |
| `Region` | `us-east-1` |

Ninguna de estas salidas es secreta. La fuente para los scripts es `infra/cdk-outputs.json`.

### Web

- `GET <WebUrl>/` responde 200 con las cabeceras de Amplify: CSP base (con `frame-ancestors 'none'`
  y `connect-src` para cualquier execute-api de la región), HSTS, `X-Content-Type-Options: nosniff`
  y `Referrer-Policy: strict-origin-when-cross-origin`.
- El `index.html` trae el meta CSP del build con la API exacta:
  `connect-src 'self' https://i9bbz0zx4h.execute-api.us-east-1.amazonaws.com https://cognito-idp.us-east-1.amazonaws.com`.
- Las rutas SPA (`/catalogo`, `/eventos/abc`) responden 200 con el mismo `index.html`.

### Prueba_Humo

| Paso | Duración |
|---|---|
| salud | 1101 ms (arranque en frío) |
| sesión estudiante | 854 ms |
| sesión organizadora | 565 ms |
| perfil estudiante | 396 ms |
| perfil organizadora | 350 ms |
| conteos iniciales | 249 ms |
| reserva | 302 ms |
| conteos del panel | 194 ms |
| eventos para medir | 8720 ms |
| p95 de reserva | **206 ms** en 50 reservas (mín. 128, máx. 217); requisito < 1000 ms (Req. 21.1) |
| restablecer datos demo | 0 usuarios y 103 ítems borrados; seed cargado de nuevo |

Después del reset la tabla vuelve a tener los 21 ítems del seed.

### Verificación de seguridad

- `GET <ApiUrl>/yo` sin token: 401 (`{"message":"Unauthorized"}`, respuesta del autorizador JWT de
  API Gateway, no una Respuesta_Error).
- Preflight `OPTIONS` desde un origen ajeno: 204 sin `Access-Control-Allow-Origin`. Desde `WebUrl`:
  `Access-Control-Allow-Origin` con el origen de la web.
- `GET <ApiUrl>/salud`: 200 `{"estado":"ok"}`.

## Problemas encontrados

- El primer `npm run deploy:web` no publicó: el `.env` raíz trae `VITE_MODO_IDENTIDAD` y
  `VITE_API_URL` del modo local, `--env-file-if-exists` las pone en el entorno del proceso y Vite
  les da prioridad sobre `packages/web/.env.production.local`. El build salió en modo local y la
  comprobación del meta CSP lo detuvo antes de subir nada. `deploy-web` ahora construye con un
  entorno sin `VITE_*` heredadas más las variables cognito generadas (`entornoBuildWeb` en
  `scripts/lib/web-aws.ts`).

## Segundo despliegue (tarea 13.2)

- Fecha: 2026-12-22, 11:26 a 11:40 (Guayaquil). Mismo entorno y credenciales que el primero. Antes
  de cada paso que escribe se comprobó la cuenta con `aws sts get-caller-identity`.
- Código desplegado: HEAD `a91d106` (registro de estudiantes 11.1, Mi perfil con `PUT /yo/perfil`
  11.2, Sistema_Visual y pantallas 12, README 13.1).
- **Límite:** Codex no revisó los commits posteriores a la fase 5 (11.1, 11.2, 12, 13.1); el usuario
  decidió continuar sin esa revisión.

### Comandos

```powershell
$env:AWS_REGION = 'us-east-1'
# 0. Instalación limpia: clon fuera de OneDrive, npm ci, typecheck, npm test, build:web, check:bundle
# 1. cdk diff (solo lectura)
npm run diff -w @pasate/infra -- -c alertEmail=<correo> --strict
# 2-4
npm run deploy -- --require-approval never
npm run deploy:web
npm run smoke
```

### Resultado

| Paso | Resultado |
|---|---|
| Instalación limpia | `npm ci`, `typecheck`, `npm test` (63 archivos, 783 pruebas con DynamoDB Local), `build:web` y `check:bundle` (125,2 KB gzip, límite 200 KB) en verde, sin cambios |
| `cdk diff` | Solo cambió el código de las 3 Lambdas (`PreRegistro`, `PostConfirmacion`, `Api`). Con `--strict` aparecen además 8 diferencias en descripciones (roles, alarmas y pila) que solo difieren en la codificación de la tilde de «Pásate» al mostrarse en la consola; el despliegue no las aplicó. Sin recursos nuevos, eliminados ni reemplazados |
| `npm run deploy` | `PasateStack` en `UPDATE_COMPLETE` (32 s). Se actualizaron las 3 Lambdas |
| Salidas | `ApiUrl`, `WebUrl`, `UserPoolId`, `UserPoolClientId`, `AmplifyAppId`, `AmplifyBranch`, `TableName` y `Region` idénticas a las del primer despliegue |
| `npm run deploy:web` | Trabajo 2 de Amplify en `SUCCEED`; zip de 228 KB |
| `npm run smoke` | Superada |

### Web publicada

- `GET <WebUrl>/` responde 200 con CSP base (`frame-ancestors 'none'`), HSTS, `nosniff` y
  `Referrer-Policy`. El `index.html` trae el meta CSP con la `ApiUrl` exacta y el título
  «Pásate (demo)».
- `/catalogo` responde 200 con el mismo `index.html`. El favicon (`/favicon.svg`) y las 4 fuentes
  Poppins `.woff2` cargan desde el mismo origen con 200.

### Prueba_Humo

| Paso | Duración |
|---|---|
| salud | 375 ms |
| sesión estudiante / organizadora | 787 ms / 645 ms |
| perfil estudiante / organizadora | 246 ms / 358 ms |
| conteos iniciales | 220 ms |
| reserva | 222 ms |
| conteos del panel | 198 ms |
| eventos para medir | 8938 ms |
| p95 de reserva | **222 ms** en 50 reservas (mín. 131, máx. 933); requisito < 1000 ms (Req. 21.1) |
| restablecer datos demo | 0 usuarios y 103 ítems borrados; seed cargado de nuevo |

`PUT /yo/perfil` no forma parte del smoke. Se comprobó aparte, con el inicio de sesión SRP de la
cuenta demo de una estudiante: guardar `carrera` y `semestre` responde 200 y `GET /yo` los devuelve;
las claves inyectadas `universidad` y `rol` se ignoran (siguen `UG` y `ESTUDIANTE`); `semestre: 99`
responde 400 `VALIDACION`. Se restauraron los valores originales y el reset del smoke dejó los datos
demo como el seed.

### Lighthouse móvil sobre la web en AWS (Req. 21.2)

Herramienta: Lighthouse 13 con Chrome, perfil móvil por defecto, 3 corridas por ruta. `/catalogo`
con la sesión de una estudiante demo.

| Ruta | Rendimiento | Accesibilidad | Buenas prácticas | SEO | FCP / LCP / TBT / CLS |
|---|---|---|---|---|---|
| `/ingresar` | 100 | 100 | 96 | 100 | 1,0 s / 1,0 s / 0 ms / 0 |
| `/catalogo` | 100 | 100 | 96 | 100 | 0,9 s / 0,9 s / 60 ms / 0,001 |

Las 3 corridas de cada ruta dieron las mismas notas. Buenas prácticas pierde 4 puntos por la
auditoría `inspector-issues` (un aviso del inspector de Chrome sobre Content-Security-Policy, sin
detalle); no se investigó.

### Seguridad

- `GET <ApiUrl>/yo` y `PUT <ApiUrl>/yo/perfil` sin token: 401 (autorizador JWT).
- Preflight `OPTIONS` desde un origen ajeno: 204 sin `Access-Control-Allow-Origin`; desde `WebUrl`,
  con el origen de la web.
- `GET <ApiUrl>/salud`: 200.
- La suscripción de correo del tema SNS de alertas figura confirmada (tiene ARN propio, no
  `PendingConfirmation`).

### Observaciones

- `cdk diff` con el método de conjunto de cambios publica la plantilla en el bucket de bootstrap de
  CDK. No toca recursos de Pásate.
- Dos `cdk diff` lanzados en paralelo se bloquean entre sí por `cdk.out`; hay que ejecutarlos en
  secuencia.

## Pendiente

- El presupuesto mensual de 5 USD no descuenta créditos ni reembolsos y cubre el costo de toda la
  cuenta, no solo el de Pásate.
- Para volver a desplegar tras cambios de infraestructura: `npm run deploy` y, si cambió la web o
  la API, `npm run deploy:web`. El bootstrap no se repite.
