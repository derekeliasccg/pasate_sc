<p align="center">
  <img src="branding/logo/logo_largo.jpeg" alt="Logo de Pásate" width="420">
</p>

# Pásate

**Estudiantes de ESPOL, UG y UCSG descubren talleres de otras universidades, ven si pueden reservar y por qué, y reservan un cupo. Los clubes publican eventos, marcan asistencia y ven por separado cupos externos ofrecidos, reservas y asistencias (ODS 4).**

Proyecto para Semana CIAP. Demo desplegada en AWS: <https://main.d17s8katu3bin1.amplifyapp.com>. Es la dirección que genera Amplify Hosting y puede ir por detrás de este código hasta el próximo despliegue (ver [`docs/despliegue.md`](docs/despliegue.md)).

> **Todo es de demostración.** Los clubes, cuentas y eventos son ficticios y no hay alianzas ni participantes confirmados. Los AWS Student Builder Groups de ESPOL, UG y UCSG son candidatos al piloto, e IEEE UCSG y Computer Society ESPOL, posibles incorporaciones. Ninguno aparece en los datos. No ingreses datos personales reales.

## Índice

1. [Inicio rápido (local)](#1-inicio-rápido-local)
2. [Cuentas demo y registro](#2-cuentas-demo-y-registro)
3. [Arquitectura](#3-arquitectura)
4. [Despliegue y eliminación en AWS](#4-despliegue-y-eliminación-en-aws)
5. [Guion de demo (5 minutos)](#5-guion-de-demo-5-minutos)
6. [Pruebas](#6-pruebas)
7. [Seguridad](#7-seguridad)
8. [Límites del MVP y funciones pospuestas](#8-límites-del-mvp-y-funciones-pospuestas)
9. [Repositorio y forma de trabajo](#9-repositorio-y-forma-de-trabajo)

| Catálogo | Ficha de un evento | Ingreso | Panel del organizador |
|---|---|---|---|
| ![Catálogo a 360 px](docs/capturas/catalogo-360.webp) | ![Ficha de evento a 360 px](docs/capturas/ficha-evento-360.webp) | ![Ingreso a 360 px](docs/capturas/ingresar-360.webp) | ![Panel del organizador a 360 px](docs/capturas/panel-organizador-360.webp) |

## 1. Inicio rápido (local)

El Entorno_Local no usa credenciales de AWS ni servicios de pago. Requisitos: Node.js 22 o superior y Docker.

```powershell
npm install
Copy-Item .env.example .env        # en bash: cp .env.example .env
# Edita .env y define PASATE_DEMO_PASSWORD (contraseña de las cuentas demo). No se versiona.
npm run local:db                   # DynamoDB Local en localhost:8000 (Docker)
npm run seed:local                 # crea la tabla y carga los datos demo
npm run dev                        # API en :3001 y web en :5173
```

Abre <http://localhost:5173> (usa `localhost`, no `127.0.0.1`). Comprobación rápida de la API: <http://localhost:5173/api/salud> responde `{"estado":"ok"}`.

| Comando | Qué hace |
|---|---|
| `npm run reset:local` | Deja los datos demo en su estado inicial: borra cuentas registradas, reservas, asistencias y eventos creados después de la carga, y vuelve a cargar el seed |
| `npm run seed:local` | Carga los datos demo en DynamoDB Local (fechas relativas al día de ejecución) |
| `npm run local:db:down` | Apaga DynamoDB Local (los datos viven en memoria y se pierden) |
| `npm run typecheck` | Verifica tipos en todos los workspaces |

Los eventos del seed empiezan entre 1 y 4 días después de cargarlos. Ejecuta `npm run reset:local` justo antes de cada ensayo.

Variables de `.env` (ver [`.env.example`](.env.example), que solo trae marcadores):

| Variable | Uso |
|---|---|
| `PASATE_DEMO_PASSWORD` | Contraseña de las cuentas demo. El seed la lee al ejecutarse |
| `PASATE_ENTORNO` / `PASATE_IDENTIDAD` | `local` para usar la Identidad_Local. La API se niega a arrancar con identidad local fuera de `PASATE_ENTORNO=local` |
| `DYNAMO_ENDPOINT`, `PASATE_TABLA` | Endpoint de DynamoDB Local y nombre de la tabla |
| `PASATE_TOPE_REGISTROS` | Tope de cuentas creadas por registro (300 por defecto) |
| `PASATE_ALERT_EMAIL` | Solo para desplegar: correo de las alarmas y del presupuesto |

## 2. Cuentas demo y registro

Todas las cuentas demo usan la contraseña que definas en `PASATE_DEMO_PASSWORD` y se identifican con la etiqueta **Demo** en la web.

| Correo | Universidad | Rol | Club |
|---|---|---|---|
| `valeria.ortiz@espol.demo.test` | ESPOL | Organizador | Club de Robótica Faro Azul (club) |
| `andres.villacis@ug.demo.test` | UG | Organizador | Capítulo de Datos Manglar Norte (capítulo) |
| `paula.jaramillo@ucsg.demo.test` | UCSG | Organizador | Asociación de Diseño Cerro Lindo (asociación) |
| `mateo.cedeno@espol.demo.test` | ESPOL | Estudiante | |
| `camila.zambrano@espol.demo.test` | ESPOL | Estudiante | |
| `lucia.mendoza@ug.demo.test` | UG | Estudiante | |
| `diego.alvarado@ug.demo.test` | UG | Estudiante | |
| `sofia.rivadeneira@ucsg.demo.test` | UCSG | Estudiante | |
| `joaquin.salazar@ucsg.demo.test` | UCSG | Estudiante | |

Fuente: [`scripts/datos-demo.ts`](scripts/datos-demo.ts).

**Eventos del seed**

| Evento | Anfitriona | Política | Estado inicial |
|---|---|---|---|
| Taller de soldadura electrónica para principiantes | ESPOL | Solo propia | Aforo 15, sin cupo externo |
| Introducción a Arduino con sensores (híbrido) | ESPOL | Invitadas: UG | Aforo 12, 2 cupos externos, 1 ya reservado por Diego (UG): queda 1 |
| Visualización de datos abiertos con hojas de cálculo (virtual) | UG | Público general | Aforo 40, 20 cupos externos |
| Bocetos rápidos para interfaces móviles | UCSG | Público general | Aforo 10, cupos externos agotados (2 de 2) y 1 cupo interno libre |

**Registrar un estudiante nuevo.** En *Crea tu cuenta* (enlace en la pantalla de ingreso, ruta `/registro`) usa un correo con uno de los dominios demo: `@espol.demo.test` (ESPOL), `@ug.demo.test` (UG) o `@ucsg.demo.test` (UCSG). Se piden nombre, apellido, carrera, semestre (1 a 12) y una contraseña de al menos 10 caracteres con una minúscula y un número. No hay verificación de correo. Las cuentas creadas por registro son siempre Estudiante; los organizadores solo vienen del seed. Se aceptan como máximo 300 registros (`PASATE_TOPE_REGISTROS`); `reset:local` y `reset:aws` los eliminan. Los correos de las cuentas demo no se pueden usar para registrarse.

## 3. Arquitectura

Todo está definido como código con AWS CDK en TypeScript ([`infra/lib/pasate-stack.ts`](infra/lib/pasate-stack.ts)), en `us-east-1`. Para generar la plantilla de CloudFormation sin desplegar nada:

```powershell
npm run synth -w @pasate/infra     # escribe infra/cdk.out/PasateStack.template.json
```

```mermaid
flowchart LR
  U[Navegador] --> A[Amplify Hosting<br/>SPA React]
  U -- "SRP, tokens" --> C[Cognito<br/>User Pool]
  U -- "HTTPS + Token_Acceso" --> G[API Gateway<br/>HTTP API]
  G -- "autorizador JWT" --> C
  G --> L[Lambda API<br/>Hono + @pasate/core]
  L --> D[(DynamoDB<br/>on-demand)]
  C -- "pre-registro" --> LP[Lambda<br/>dominio y tope]
  C -- "post-confirmación" --> LC[Lambda<br/>Registro_Cuenta]
  LC --> D
  LP --> D
  G --> W[CloudWatch Logs<br/>14 días]
  L --> W
  W --> AL[Alarmas 5xx y errores]
  AL --> S[SNS]
  B[AWS Budgets 80 %] --> S
  S --> M[Correo]
```

| Parte | AWS | Notas |
|---|---|---|
| Web | Amplify Hosting | SPA estática con CSP, HSTS, `X-Content-Type-Options` y `frame-ancestors 'none'` |
| Cuentas y sesión | Cognito User Pool | Cliente público sin secreto, revocación de tokens y prevención de errores de existencia de usuario |
| API | API Gateway HTTP API + Lambda (Node.js) | Todas las rutas con autorizador JWT salvo `/salud`; límites de tasa y ráfaga |
| Datos | DynamoDB (tabla única, on-demand, cifrada) | Reserva atómica con transacción condicional |
| Operación | CloudWatch, SNS, Budgets | Logs a 14 días, alarmas por correo, presupuesto con alerta al 80 % |

**Cómo el Entorno_Local la reproduce**

| En AWS | En local |
|---|---|
| Amplify Hosting | Vite en `:5173`, con `/api` reenviado a la API |
| API Gateway + Lambda | Servidor Node en `:3001` con la misma app Hono |
| Cognito y sus triggers | Identidad_Local: mismos dominios permitidos, mismo Rol Estudiante en el registro y mismo tope |
| DynamoDB | DynamoDB Local en Docker, mismo repositorio y mismas transacciones |
| `@pasate/core` empaquetado en la Lambda | El mismo paquete para permisos, elegibilidad, cupos, asistencia y conteos |

## 4. Despliegue y eliminación en AWS

> **El despliegue cambia recursos de tu cuenta de AWS y requiere aprobación explícita del responsable del proyecto.** Usa tus propias credenciales (`aws login` o SSO); nunca van en el repositorio. Antes de cada despliegue revisa el costo esperado.

**Costo esperado:** menos de 1 USD al mes con el volumen de la demo (Lambda, API Gateway, DynamoDB on-demand, Cognito y Amplify en sus capas de uso bajo). AWS Budgets avisa por correo al 80 % de un monto mensual de 5 USD, configurable. El registro del primer despliegue está en [`docs/despliegue.md`](docs/despliegue.md).

Requisitos: AWS CLI, cuenta con `cdk bootstrap` hecho una vez en `us-east-1` y un `.env` con `PASATE_DEMO_PASSWORD` y `PASATE_ALERT_EMAIL`.

```powershell
$env:AWS_REGION = 'us-east-1'
npm run deploy        # cdk deploy de PasateStack; escribe infra/cdk-outputs.json (ignorado por git)
npm run seed:aws      # crea las cuentas demo en Cognito y carga los datos en DynamoDB
npm run deploy:web    # compila la web y la publica en Amplify Hosting
npm run smoke         # Prueba_Humo: sesión, reserva, conteos, p95 de 50 reservas y reset de datos
npm run reset:aws     # restablece los datos demo en AWS
npm run destroy       # elimina todos los recursos de Pásate
```

La Prueba_Humo sale con código distinto de 0 e indica el paso fallido si algo falla. La primera vez, AWS envía un correo para confirmar la suscripción de las alarmas.

## 5. Guion de demo (5 minutos)

Prepara dos ventanas del navegador (una por rol, o una normal y otra privada) y ejecuta `npm run reset:local` justo antes. Todas las cuentas usan `PASATE_DEMO_PASSWORD`.

| # | Min | Quién | Qué hacer y qué se ve |
|---|---|---|---|
| 1 | 0:00 a 1:00 | Valeria Ortiz (ESPOL, organizadora) | *Publicar evento*. Completa las tres secciones: información, fecha y lugar, inscripción. Elige política *Invitadas*, marca UG, pon 1 cupo externo y escribe las instrucciones para visitantes. El formulario muestra el cupo interno resultante. Al publicar aparece la ficha. |
| 2 | 1:00 a 2:00 | Lucía Mendoza (UG, estudiante) | *Catálogo*: cada tarjeta dice si puede reservar. Abre *Taller de soldadura* (solo ESPOL): la etiqueta dice "No puedes reservar" con el motivo `SOLO_UNIVERSIDAD_ANFITRIONA`. Pulsa **Reservar** de todos modos: el servidor responde 403 y la ficha muestra el mismo motivo. |
| 3 | 2:00 a 3:00 | Lucía Mendoza (UG) | Abre *Introducción a Arduino* (ESPOL invita a UG, queda 1 cupo externo). Pulsa **Reservar**: la confirmación muestra el campus, las instrucciones para entrar y el enlace de acceso (es híbrido). Verifica que aparece en *Mis reservas*. |
| 4 | 3:00 a 3:45 | Sofía Rivadeneira (UCSG, estudiante) | Abre el mismo evento. UCSG no está invitada, así que la etiqueta dice `UNIVERSIDAD_NO_INVITADA`; al pulsar **Reservar** el servidor rechaza el intento y el cupo externo que tomó UG sigue intacto. Para ver un rechazo por cupo agotado, abre *Bocetos rápidos* (UCSG) con Mateo Cedeño (ESPOL, sin reserva allí): ve `CUPOS_EXTERNOS_AGOTADOS` aunque queden cupos internos. |
| 5 | 3:45 a 5:00 | Valeria Ortiz (ESPOL) | *Mis eventos*, luego *Introducción a Arduino*. Los conteos externos van en tres cifras separadas: **2 cupos ofrecidos, 2 reservas** (Diego y Lucía) y **0 asistencias**. Pulsa **Marcar asistencia** en Lucía: asistencias externas pasa a 1 y el desglose muestra UG con 2 reservas y 1 asistencia. Para la segunda marca, abre el panel en otra pestaña antes de marcar y marca de nuevo ahí: responde "Ya estaba registrada" y los conteos no cambian. Cierra con el bloque *interno*, que no se suma a los externos. |

Notas para quien presenta:

- En el paso 2 el botón **Reservar** se deja visible a propósito, para mostrar que la decisión es del servidor y no de la interfaz.
- En el paso 4 el motivo mostrado es `UNIVERSIDAD_NO_INVITADA`, que tiene precedencia sobre los motivos de cupo.
- Una vez marcada la asistencia, el botón se reemplaza por "Asistió" con la hora. Por eso la segunda marca se muestra con una pestaña desactualizada. La prueba de extremo a extremo y las pruebas de la API cubren también la segunda marca directa.
- Si repites el ensayo, ejecuta `npm run reset:local` antes de volver a empezar.

## 6. Pruebas

Ninguna prueba usa AWS ni otra red externa. Los clientes de DynamoDB de las pruebas solo aceptan localhost.

| Comando | Qué ejecuta | Necesita |
|---|---|---|
| `npm test` | Todas las pruebas, incluidas las de integración | `npm run local:db` |
| `npm run test:unit` | Todo lo que no usa Docker: core, api en memoria, web, infra y scripts | Solo `npm install` |
| `npm run build:web` y `npm run check:bundle` | Suma el JavaScript inicial de la web comprimido con gzip y falla si supera 200 KB | La web compilada |

| Grupo | Qué cubre |
|---|---|
| `core` | Reglas puras: validación de eventos, elegibilidad y precedencia de motivos, cupos por bolsa, conteos ODS 4, visibilidad del enlace de acceso, catálogo, tiempo en UTC-5 y formato de errores |
| `api` | App Hono con repositorio en memoria: 401 en rutas protegidas, roles y 403, valores del cliente ignorados, cada motivo de restricción, asistencia idempotente, panel, CORS, 500 sin traza y logs sin datos personales |
| `api-integracion` | Repositorio contra DynamoDB Local: reservas simultáneas por el último cupo, el mismo estudiante en paralelo y marcas de asistencia simultáneas |
| `web` | Interfaz según el rol que devuelve la API, catálogo y ficha, reserva, Mis reservas, panel con conteos separados y cliente HTTP |
| `infra` | Aserciones de AWS CDK: autorizador JWT, DynamoDB on-demand, retención de logs, IAM mínimo, cabeceras, alarmas y presupuesto |
| `scripts` y `scripts-integracion` | Dataset demo, seed y reset, guardas de los scripts de AWS con Cognito simulado, Prueba_Humo y el flujo completo: publicar, rechazo de UG en un evento solo ESPOL, reserva con UG invitada, asistencia y conteos |

Las reglas de dominio también se verifican con **pruebas de propiedades (fast-check, al menos 100 iteraciones)**, por ejemplo precedencia de motivos, conteos coherentes y validación de dominios y de destino de retorno. Cada prueba lleva en su nombre el ID del criterio que valida. Detalle en [`docs/pruebas.md`](docs/pruebas.md).

## 7. Seguridad

- **Sesión:** Cognito emite el Token_Acceso (60 minutos como máximo) y el Token_Refresco (8 horas). La web los guarda en cookies `Secure` y `SameSite=Strict`, no en `localStorage`. Al cerrar sesión se revoca el token de refresco.
- **Universidad, Rol y Club se derivan solo en el servidor**, del Registro_Cuenta asociado al `sub` del token. Si el cliente envía esos valores en el cuerpo, la consulta o las cabeceras, se ignoran.
- **Reserva atómica:** la comprobación de reserva existente, de cupo, la creación y el descuento ocurren en una sola transacción condicional de DynamoDB. No hay sobreventa ni reservas duplicadas, con cada bolsa de cupos (interno y externo) separada.
- **Navegador:** CSP con `frame-ancestors 'none'`, HSTS y `nosniff`. CORS solo desde el origen de la web.
- **IAM mínimo:** cada Lambda recibe solo las acciones de DynamoDB que usa, sobre su tabla e índices.
- **Datos:** sin secretos en el repositorio (`.env` ignorado), correos solo en dominios demo y logs sin tokens, contraseñas, correos ni nombres.
- **Privacidad:** el organizador anfitrión ve de cada estudiante solo nombre, apellido, universidad y carrera, nunca el correo.

## 8. Límites del MVP y funciones pospuestas

**Pospuestas para enero:** proyectos, búsqueda de colaboradores, lista de espera, códigos QR, notificaciones, verificación institucional, registro con dominios institucionales reales y multicampus real. También quedan fuera: verificación de correo, recuperación de contraseña, MFA, dominio propio, alta de clubes por autoservicio, subida de imágenes, cancelación de reservas y edición o cancelación de eventos publicados.

**Fuera de esta entrega por falta de tiempo:**

- Perfiles públicos y privados de club (secciones *Clubes* y *Mi club*). Hoy el club se ve como texto en la ficha del evento y en Mi perfil.
- Vista de *Indicadores* ODS 4 por universidad. El panel de cada evento y el resumen de *Mis eventos* sí separan cupos externos ofrecidos, reservas y asistencias, con desglose por universidad.

**Límites de diseño:** la asistencia se puede marcar en cualquier momento, para ensayar con eventos futuros. El registro no limita por IP (requeriría AWS WAF, que es de pago); el abuso se contiene con el tope de registros y el restablecimiento de datos. No hay IA generativa ni chatbot. La dirección web de la demo es la que genera Amplify Hosting.

## 9. Repositorio y forma de trabajo

| Carpeta | Contenido |
|---|---|
| `packages/core` (`@pasate/core`) | Modulo_Reglas puro, sin E/S: esquemas zod, elegibilidad, cupos, conteos y tiempo |
| `packages/api` (`@pasate/api`) | API Hono para Lambda y servidor local, repositorio DynamoDB, Identidad_Local y triggers de Cognito |
| `packages/web` (`@pasate/web`) | SPA con React, Vite y React Router |
| `infra` (`@pasate/infra`) | `PasateStack` de AWS CDK |
| `scripts` (`@pasate/scripts`) | Seed, reset, dev, deploy, deploy-web, smoke y check-bundle |
| `docs` | [`despliegue.md`](docs/despliegue.md), [`pruebas.md`](docs/pruebas.md), [`checkpoint.md`](docs/checkpoint.md), [`reviews/`](docs/reviews) y [`capturas/`](docs/capturas) |
| `.kiro/specs/pasate-mvp` | [Requisitos](.kiro/specs/pasate-mvp/requirements.md), [diseño](.kiro/specs/pasate-mvp/design.md) y [tareas](.kiro/specs/pasate-mvp/tasks.md) |
| `branding` | Logo y animación |

**Stack:** npm workspaces, TypeScript estricto, React, Hono, DynamoDB con AWS SDK v3, Amazon Cognito, AWS CDK, Vitest, fast-check y DynamoDB Local.

**Forma de trabajo:** Kiro implementa las tareas de la especificación en orden, con pruebas en verde y un commit por tarea (Conventional Commits que citan la tarea). Después Codex CLI revisa ese commit en modo lectura y escribe sus hallazgos en [`docs/reviews/`](docs/reviews); Kiro aplica las correcciones en un commit aparte. Las reglas de cada agente están en [`AGENTS.md`](AGENTS.md) y [`.kiro/steering/pasate.md`](.kiro/steering/pasate.md). Ante cualquier duda, manda la especificación.
