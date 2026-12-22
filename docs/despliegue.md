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

## Pendiente

- **Confirmar la suscripción SNS:** AWS envía un correo de confirmación a `PASATE_ALERT_EMAIL`.
  Hasta abrir el enlace, las alarmas no llegan por correo. El presupuesto (AWS Budgets) envía sus
  avisos directamente, sin esa confirmación.
- El presupuesto mensual de 5 USD no descuenta créditos ni reembolsos y cubre el costo de toda la
  cuenta, no solo el de Pásate.
- Para volver a desplegar tras cambios de infraestructura: `npm run deploy` y, si cambió la web o
  la API, `npm run deploy:web`. El bootstrap no se repite.
