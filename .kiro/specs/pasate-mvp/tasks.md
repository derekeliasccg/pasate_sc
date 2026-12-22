# Implementation Plan: Pásate MVP

## Overview

Plan en seis fases, en el orden acordado: recorrido mínimo con datos demo → permisos y reserva → asistencia y conteos → pruebas → despliegue en AWS → pulido (funciones deseables, UI y README). La tarea 1 deja funcionando en local publicar un evento y hacer una reserva válida de extremo a extremo.

Reglas de ejecución:

- Kiro ejecuta las tareas en orden, una a la vez. Cada subtarea termina con las pruebas en verde y un commit con Conventional Commits que cita su número (por ejemplo, `feat(core): precedencia de motivos [3.1]`). El plan tiene más de 20 subtareas, así que cubre el posible mínimo de 20 commits.
- Después de cada commit, Codex CLI revisa el diff en modo lectura y escribe sus hallazgos solo en `docs/reviews/<tarea>.md`. Kiro aplica las correcciones en un commit aparte antes de pasar a la siguiente subtarea.
- Cada prueba lleva en su nombre el ID del criterio (`R8.7 …`). Cada prueba de propiedad usa fast-check con al menos 100 iteraciones y la etiqueta `Feature: pasate-mvp, Property N: …`.
- Las pruebas de propiedad van junto a la funcionalidad que verifican, para que Codex revise reglas y pruebas en el mismo diff. La fase 4 agrega la integración, la concurrencia y el recorrido de extremo a extremo.
- Las tareas marcadas con `*` son opcionales. Ninguna acción crea recursos en AWS antes de la tarea 9.8, que se detiene a esperar aprobación.

## Tasks

### Fase 1: Recorrido mínimo con datos demo

- [x] 1. Recorrido mínimo: publicar un evento y reservarlo de extremo a extremo en local
  - [x] 1.1 Inicializar el repositorio y el monorepo
    - Ejecutar `git init` dentro de la carpeta del proyecto y crear un `.gitignore` para `node_modules`, `dist`, `cdk.out` y `.env*` (excepto `.env.example`)
    - Crear el `package.json` raíz con workspaces `packages/core`, `packages/api`, `packages/web`, `infra` y `scripts`, más `tsconfig.base.json` y `vitest.workspace.ts`
    - Crear `docker-compose.yml` con `amazon/dynamodb-local` en el puerto 8000
    - Crear `.env.example` con marcadores: `PASATE_ENTORNO`, `PASATE_IDENTIDAD`, `PASATE_DEMO_PASSWORD`, `DYNAMO_ENDPOINT`, `PASATE_TABLA`, `PASATE_TOPE_REGISTROS`, `VITE_MODO_IDENTIDAD`, `VITE_API_URL`
    - Crear `AGENTS.md` y `.kiro/steering/pasate.md` con el stack, los comandos, las convenciones, las reglas de seguridad y el protocolo Kiro ↔ Codex, además de `docs/reviews/.gitkeep`
    - _Requirements: 16.1, 17.4, 17.5_
  - [x] 1.2 Implementar el núcleo mínimo de `@pasate/core`
    - Crear `tipos.ts`, `tiempo.ts` (`instanteDesdeLocal`, `partesLocales`, `formatearFechaHora` con UTC-5 fijo) y `capacidad.ts` (`cupoInterno`, `capacidadDeBolsa`)
    - Crear `validacion.ts` con `EsquemaEventoNuevo` (zod, `.strip()`) y todas las reglas de campo, más `aErroresDeCampo`
    - Crear `errores.ts` con `ErrorPasate` y `aRespuestaError` (`codigo`, `mensaje`, `idSolicitud`, `campos`; 500 `ERROR_INTERNO` sin traza)
    - _Requirements: 6.3, 6.4, 6.5, 6.6, 6.7, 6.8, 6.9, 6.10, 6.11, 6.12, 6.13, 6.14, 6.15, 6.16, 6.17, 20.1, 20.2, 20.4_
  - [x] 1.3 Implementar el repositorio DynamoDB y la tabla local
    - Crear `scripts/crear-tabla-local.ts` con la tabla `Pasate` (`PK`/`SK`, GSI1, GSI2) en DynamoDB Local
    - Implementar en `packages/api/src/repositorio/dynamo.ts` (SDK v3, `DynamoDBDocumentClient`) los métodos `obtenerCuenta`, `obtenerClub`, `crearEvento`, `obtenerEvento`, `listarEventos` y `reservar`
    - `reservar` usa `TransactWriteItems` con el `Put` condicionado por `attribute_not_exists(PK)` y el `Update` del contador de la bolsa condicionado por `contador < capacidad AND inicio > ahora`
    - _Requirements: 8.13, 9.1_
  - [x] 1.4 Crear el dataset demo, el seed local y el reset local
    - Crear `scripts/datos-demo.ts` con las 3 universidades, clubes de al menos 2 tipos, un organizador por club, 2 estudiantes por universidad y correos en los dominios demo, todo con `esDemo: true`
    - Incluir los eventos requeridos con fechas relativas a `ahora`: ESPOL Solo_Propia; ESPOL Invitadas con UG y exactamente 1 cupo externo libre; uno Publico_General; uno con el cupo externo agotado y cupo interno libre
    - Crear `scripts/seed.ts --destino local`, que escribe el dataset y los usuarios de la Identidad_Local con la contraseña de `PASATE_DEMO_PASSWORD`, y falla con un mensaje claro si la variable falta
    - Crear `scripts/reset.ts --destino local`, que restaura el estado inicial
    - _Requirements: 4.1, 4.2, 4.3, 4.6, 4.7, 4.8, 4.9, 4.10, 4.11_
  - [x] 1.5 Implementar la API Hono mínima con la Identidad_Local
    - Crear `createApp(deps)` con el middleware de `idSolicitud`, logs JSON sin PII, errores (`aRespuestaError`), autenticación y carga del Registro_Cuenta (403 `CUENTA_SIN_REGISTRO`)
    - Crear `identidad/local.ts` con `/local/auth/login` y `/local/auth/logout`: hash `scrypt`, JWT HS256 con clave aleatoria por proceso, el mismo mensaje genérico para cuenta inexistente y contraseña incorrecta, y la guardia que impide arrancar fuera del entorno local
    - Crear las rutas `GET /salud`, `GET /yo`, `GET /eventos`, `GET /eventos/:id`, `POST /eventos` (solo organizador, con el club de la sesión) y `POST /eventos/:id/reservas` (clasificación interna o externa más la transacción)
    - Crear `packages/api/src/local.ts` (servidor Node en el puerto 3001) y `scripts/dev.ts`, que arranca la API y Vite
    - _Requirements: 1.2, 1.4, 1.5, 1.11, 6.1, 6.2, 8.1, 8.12, 16.10, 17.1, 17.6, 20.1, 20.5_
  - [x] 1.6 Implementar la web mínima
    - Crear el proyecto Vite + React + React Router con un proxy `/api` al puerto 3001
    - Crear `auth/` con la interfaz `ClienteAuth` y su implementación local (cookie `Secure`, `SameSite=Strict`), y un cliente HTTP que interpreta `Respuesta_Error`
    - Crear las pantallas `/ingresar`, `/catalogo`, `/eventos/:id` (botón de reservar y confirmación con sede, instrucciones y enlace) y `/org/eventos/nuevo` (formulario en 3 secciones)
    - Crear una navegación básica por rol a partir de `GET /yo`
    - _Requirements: 1.3, 1.7, 1.8, 1.9, 6.18, 7.1, 7.2, 7.5, 10.3_
  - [x] 1.7 Escribir una prueba HTTP mínima del recorrido
    - Contra el servidor local: un organizador ESPOL publica un evento Publico_General, un estudiante UG lo reserva y recibe 201, y el contador externo sube a 1
    - _Requirements: 6.1, 8.12_

- [x] 2. Checkpoint: demo mínima en local
  - Verificar que pasan todas las pruebas y recorrer manualmente login → publicar → catálogo → reservar. Preguntar al usuario si hay dudas antes de seguir.

### Fase 2: Permisos y reserva

- [x] 3. Reglas de elegibilidad, autorización y reserva completa
  - [x] 3.1 Implementar `elegibilidad.ts` en el core
    - Crear `clasificar`, `evaluarElegibilidad` con el reloj como parámetro, `ORDEN_MOTIVOS`, `ESTADO_HTTP_MOTIVO` y `TEXTO_MOTIVO`
    - _Requirements: 8.1, 8.2, 8.3, 8.4, 8.5, 8.6, 8.7, 8.8, 8.9, 8.10, 8.14_
  - [ ]* 3.2 Escribir la prueba de propiedad de clasificación
    - **Property 9: Clasificación interna o externa**
    - **Validates: Requirements 8.1**
  - [x] 3.3 Escribir la prueba de propiedad de precedencia de motivos
    - **Property 10: El motivo devuelto es el primero que aplica**
    - **Validates: Requirements 8.2, 8.3, 8.4, 8.5, 8.6, 8.7, 8.8, 8.9**
  - [x] 3.4 Integrar la elegibilidad en la API y crear el repositorio en memoria
    - Crear `repositorio/memoria.ts` con la misma interfaz y transacciones síncronas
    - Devolver la `elegibilidad` en el catálogo y la ficha. En `POST /reservas`: evaluar primero; ejecutar la transacción; ante `ConditionalCheckFailed` releer el evento y reevaluar; ante `TransactionConflict` reintentar hasta 5 veces y luego responder 503 `CONFLICTO_TEMPORAL`; responder 404 si el evento no existe
    - Usar el motivo como `codigo`, con el estado de `ESTADO_HTTP_MOTIVO`
    - _Requirements: 7.6, 8.2, 8.3, 8.4, 8.5, 8.6, 8.7, 8.8, 8.10, 8.11, 8.12, 9.1, 9.5, 20.3_
  - [x] 3.5 Escribir la prueba de propiedad de equivalencia entre estado y reserva
    - **Property 6: El estado mostrado coincide con el resultado de reservar**
    - **Validates: Requirements 7.6, 8.12, 20.3**
  - [x] 3.6 Escribir la prueba de propiedad de bolsas separadas
    - **Property 11: Las bolsas nunca se mezclan ni se sobrepasan, y no hay duplicados**
    - **Validates: Requirements 8.13, 9.3, 9.4**
  - [x] 3.7 Aplicar la autorización por rol y club e ignorar los campos del cliente
    - Los esquemas usan `.strip()`. Ninguna ruta lee universidad, rol, club ni sub de la solicitud
    - Responder 403 `PROHIBIDO` cuando un estudiante intenta publicar
    - Configurar CORS con el origen de la web
    - _Requirements: 1.5, 1.6, 1.13, 6.1, 6.2_
  - [x] 3.8 Escribir la prueba de propiedad de campos del cliente ignorados
    - **Property 1: Los valores enviados por el cliente no cambian las decisiones**
    - **Validates: Requirements 1.6, 3.6, 5.9, 6.1**
  - [x] 3.9 Implementar la visibilidad del enlace y el motivo en la web
    - Crear `visibilidad.ts` (`puedeVerEnlace`) y aplicarlo en la ficha
    - En la web: mostrar el texto del motivo junto al botón (texto e icono); mantener el botón visible para estudiantes; ocultarlo para organizadores; tras un rechazo, mostrar el motivo y refrescar la elegibilidad y los cupos
    - _Requirements: 7.7, 7.8, 7.9, 7.10, 10.4, 14.7_
  - [ ]* 3.10 Escribir la prueba de propiedad de visibilidad del enlace
    - **Property 7: El Enlace_Acceso solo se entrega a quien corresponde**
    - **Validates: Requirements 7.10**
  - [x] 3.11 Implementar Mis reservas
    - Crear `GET /yo/reservas` (GSI2 `USER#sub` + `BatchGetItem` de los eventos) y la pantalla `/mis-reservas` con sede, instrucciones, enlace y estado de asistencia
    - _Requirements: 10.1, 10.2_
  - [ ]* 3.12 Escribir la prueba de propiedad de Mis reservas
    - **Property 12: Mis reservas contiene solo las propias**
    - **Validates: Requirements 10.2**
  - [x] 3.13 Implementar el filtro del catálogo, la URL compartible y el retorno tras el login
    - Crear `catalogo.ts` (`filtrarCatalogo`) y `destino.ts` (`sanitizarDestino`)
    - En la web: filtro por universidad; tarjetas con facilitador, fecha y modalidad; redirección `/ingresar?destino=` con regreso a la ficha
    - _Requirements: 7.3, 7.4, 7.11, 7.12, 7.13_
  - [ ]* 3.14 Escribir la prueba de propiedad del catálogo
    - **Property 5: El catálogo contiene exactamente los eventos vigentes, filtrados y ordenados**
    - **Validates: Requirements 7.2, 7.4**
  - [ ]* 3.15 Escribir la prueba de propiedad del destino de retorno
    - **Property 8: El destino de retorno siempre es una ruta interna**
    - **Validates: Requirements 7.13**
  - [ ]* 3.16 Escribir la prueba de propiedad de validaciones
    - **Property 3: Las validaciones aceptan lo válido y señalan el campo inválido**
    - **Validates: Requirements 2.8, 3.7, 5.8, 6.3, 6.4, 6.5, 6.6, 6.7, 6.9, 6.10, 6.11, 6.12, 6.13, 6.14, 6.15, 6.16, 6.17, 20.2**
  - [ ]* 3.17 Escribir la prueba de propiedad de ida y vuelta de fecha y hora
    - **Property 4: Ida y vuelta de fecha y hora en Guayaquil**
    - **Validates: Requirements 6.8, 15.4**

- [x] 4. Checkpoint: permisos y reserva
  - Verificar que pasan todas las pruebas. Recorrer manualmente: un estudiante UG ve el motivo en el evento Solo_Propia de ESPOL, su intento recibe 403 y luego reserva en el evento con UG invitada. Preguntar al usuario si hay dudas.

### Fase 3: Asistencia y conteos

- [x] 5. Marca de asistencia y conteos del panel
  - [x] 5.1 Implementar `conteos.ts` en el core
    - Crear `calcularConteosEvento`, `sumarConteos`, `particionarPorMomento` y `proyectarEstudianteParaOrganizador`
    - _Requirements: 3.9, 11.1, 11.2, 12.4, 12.5, 12.6, 12.7, 12.8_
  - [x] 5.2 Escribir la prueba de propiedad de coherencia de conteos
    - **Property 15: Los conteos del evento y del club son coherentes**
    - **Validates: Requirements 12.4, 12.5, 12.6, 12.7, 12.8**
  - [ ]* 5.3 Escribir la prueba de propiedad de proyección mínima
    - **Property 13: El organizador solo recibe datos mínimos del estudiante**
    - **Validates: Requirements 3.9, 11.2**
  - [x] 5.4 Implementar las rutas del organizador
    - `GET /club/eventos`: eventos próximos y pasados con conteos y el resumen del club
    - `GET /club/eventos/:id/reservas`: proyección mínima más conteos; 403 si el organizador es de otro club
    - `PUT /club/eventos/:id/reservas/:reservaId/asistencia`: `UpdateItem` condicionado; 200 `{ cambiado: false }` si ya estaba marcada; 403 para estudiantes y organizadores ajenos; 404 si la reserva es de otro evento
    - _Requirements: 11.1, 11.3, 11.4, 11.5, 11.6, 11.7, 11.8, 12.8_
  - [x] 5.5 Escribir la prueba de propiedad de idempotencia de asistencia
    - **Property 14: Marcar asistencia es idempotente**
    - **Validates: Requirements 11.6**
  - [x] 5.6 Implementar el panel del organizador en la web
    - `/org/eventos`: lista de próximos y pasados con el resumen del club
    - `/org/eventos/:id`: tabla de reservas sin correos con botón para marcar asistencia; tres valores rotulados (ofrecidos, reservas y asistencias externas), desglose por universidad y bloque interno separado; refresco de conteos tras cada marca
    - _Requirements: 11.1, 11.2, 12.1, 12.2, 12.3, 12.8, 12.9_

- [x] 6. Checkpoint: asistencia y conteos
  - Verificar que pasan todas las pruebas. Recorrer manualmente: marcar dos veces la misma reserva y confirmar que los conteos no cambian. Preguntar al usuario si hay dudas.

### Fase 4: Pruebas

- [x] 7. Suite de pruebas completa y repetible
  - [x] 7.1 Escribir pruebas de ejemplo de reglas y autorización (API con repositorio en memoria)
    - Al menos un caso por cada Motivo_Restriccion con su estado HTTP; 404 de evento inexistente
    - Un estudiante interno no consume el cupo externo
    - Un organizador de otro club no ve reservas ni marca asistencias
    - _Requirements: 8.10, 8.11, 18.2, 18.4, 18.7_
  - [x] 7.2 Escribir pruebas de integración de concurrencia contra DynamoDB Local
    - N = 10 estudiantes distintos y K ∈ {1, 3} cupos restantes: exactamente min(N, K) reservas y el resto con cupos agotados
    - El mismo estudiante envía 5 solicitudes simultáneas: una sola reserva
    - Marcas de asistencia simultáneas: una sola marca
    - Una transacción fallida no deja cambios
    - _Requirements: 9.2, 9.3, 9.5, 11.7, 18.3_
  - [x] 7.3 Escribir la prueba de extremo a extremo del flujo obligatorio
    - Contra el servidor local con la Identidad_Local: publicar; rechazo del estudiante UG en el evento Solo_Propia de ESPOL; reserva en el evento con UG invitada; marca de asistencia; conteos del panel; una segunda marca no cambia los conteos
    - _Requirements: 18.5, 18.10_
  - [x] 7.4 Dejar listo el comando único y las pruebas de ejemplo restantes
    - `npm test` ejecuta todas las capas sin AWS y, si DynamoDB Local no responde, muestra un mensaje que indica `npm run local:db`
    - Ejemplos: 401 en cada ruta protegida; guardia de la Identidad_Local; contenido del dataset demo; 500 sin traza; `idSolicitud` presente en los logs; logs sin tokens, correos ni nombres
    - _Requirements: 1.11, 4.1, 4.2, 4.3, 16.10, 17.6, 18.1, 20.4, 20.5_
  - [ ]* 7.5 Escribir la prueba de propiedad de forma de los errores
    - **Property 17: Todo error tiene la forma de Respuesta_Error**
    - **Validates: Requirements 20.1, 20.4**

- [x] 8. Checkpoint: suite completa
  - Verificar que `npm test` pasa de principio a fin en una instalación limpia. Preguntar al usuario si hay dudas.

### Fase 5: Despliegue en AWS

- [x] 9. Infraestructura CDK y despliegue
  - [x] 9.1 Implementar `dominios.ts` y los disparadores de Cognito
    - Crear `universidadDeCorreo`, `DOMINIOS_PERMITIDOS` y `registroDesdeAutoRegistro`
    - `triggers/preRegistro.ts`: valida el dominio y el Tope_Registros, y aplica `autoConfirmUser` solo en `PreSignUp_SignUp`
    - `triggers/postConfirmacion.ts`: `Put` con `attribute_not_exists` más `ADD` al contador
    - Pruebas de ejemplo de ambos disparadores, incluido el tope en el límite
    - _Requirements: 2.2, 2.4, 2.5, 2.11, 2.13, 17.3, 18.8_
  - [x] 9.2 Escribir la prueba de propiedad de dominio y rol
    - **Property 2: El dominio del correo determina la Universidad y el registro siempre es Estudiante**
    - **Validates: Requirements 2.2, 2.5, 2.11, 17.3**
  - [x] 9.3 Crear el handler de Lambda y el adaptador de identidad de API Gateway
    - `lambda.ts` con `hono/aws-lambda`; `identidad/apigw.ts` lee los claims del autorizador y comprueba `token_use` y `client_id`; no importa el módulo local
    - _Requirements: 1.4, 1.5, 16.3, 16.16_
  - [x] 9.4 Crear `PasateStack` en CDK
    - Tabla bajo demanda con GSI; User Pool (plan Lite, política de contraseña, triggers) y cliente (sin secreto, SRP, revocación, prevención de errores de existencia, 60 min / 8 h, atributos limitados)
    - 3 `NodejsFunction` (Node.js 22, arm64) con `LogGroup` de 14 días e IAM mínimo con `dynamodb:LeadingKeys` en los disparadores
    - HTTP API con autorizador JWT por defecto (salvo `/salud`), CORS para el origen de Amplify, throttling y logs de acceso sin IP
    - Amplify `CfnApp` + `CfnBranch` con regla SPA y cabeceras de seguridad
    - Alarmas de 5xx y de errores con SNS por correo; `CfnBudget` con alerta al 80 %; etiquetas; salidas; `RemovalPolicy.DESTROY`
    - _Requirements: 1.1, 1.2, 1.13, 2.7, 2.10, 16.1, 16.2, 16.3, 16.4, 16.5, 16.6, 16.7, 16.8, 16.9, 16.11, 16.12, 16.13, 16.14, 16.15_
  - [x] 9.5 Escribir las pruebas de aserciones de CDK
    - Autorizador JWT, bajo demanda, retención de 14 días, IAM limitado por función, cliente sin secreto con revocación, CORS, cabeceras de Amplify, presupuesto, alarmas y etiquetas
    - _Requirements: 18.9_
  - [x] 9.6 Implementar el `ClienteAuth` de Cognito en la web
    - `aws-amplify/auth` v6 con importación modular y `CookieStorage` (`secure`, `sameSite: 'strict'`); `signOut` revoca el Token_Refresco; configuración por variables `VITE_*` generadas desde las salidas de la pila
    - _Requirements: 1.1, 1.3, 1.12_
  - [x] 9.7 Crear los scripts de AWS
    - `seed.ts --destino aws` (`AdminCreateUser` con `SUPPRESS` + `AdminSetUserPassword` permanente desde `PASATE_DEMO_PASSWORD`) y `reset.ts --destino aws`
    - `deploy-web.ts` (salidas → `.env.production` → build → zip → `create-deployment` → `PUT` → `start-deployment`)
    - `smoke.ts` (login con Cognito, reserva, verificación de conteos, medición de p95 con 50 solicitudes, código de salida y reset al final)
    - Scripts npm `deploy`, `deploy:web`, `seed:aws`, `smoke` y `destroy`
    - _Requirements: 4.4, 4.11, 21.1, 21.4, 21.5, 21.6_
  - [x] 9.8 Revisar el costo, pedir aprobación y desplegar
    - Ejecutar `cdk synth --strict` y `cdk diff`, y estimar el costo mensual con la skill `aws-billing-and-cost-management`
    - **Detenerse y pedir aprobación explícita del usuario** antes de `cdk bootstrap` y `cdk deploy`
    - Con la aprobación: desplegar, ejecutar `seed:aws`, `deploy:web` y `smoke`, y registrar el resultado y el p95
    - _Requirements: 16.17, 21.1, 21.4_

- [x] 10. Checkpoint: demo en AWS
  - Verificar que la Prueba_Humo pasa y que la web de Amplify muestra el flujo obligatorio. Preguntar al usuario si hay dudas.

### Fase 6: Pulido (funciones deseables, UI y README)

- [x] 11. Funciones deseables
  - [x] 11.1 Implementar el registro de estudiantes
    - `POST /local/auth/registro` con las mismas funciones del core
    - Pantalla `/registro` con validación zod, aviso de demo y la lista de dominios
    - Cognito `signUp` → `signIn` → `PUT /yo/perfil` con carrera y semestre
    - Errores: `DOMINIO_NO_PERMITIDO`, `TOPE_REGISTROS`, `UsernameExistsException`
    - _Requirements: 2.1, 2.3, 2.6, 2.8, 2.9, 2.12, 2.13, 2.14_
  - [x] 11.2 Implementar Mi perfil
    - `PUT /yo/perfil` con esquemas por rol que ignoran correo, universidad, rol y club; pantalla `/perfil` con campos de solo lectura y enlace a Mi club para organizadores
    - _Requirements: 3.1, 3.2, 3.3, 3.4, 3.5, 3.6, 3.7, 3.8_
  - [x] 11.3 Implementar los perfiles de club
    - `GET /clubes`, `GET /clubes/:id`, `PUT /club/perfil` (club de la sesión, nombre, tipo y universidad de solo lectura)
    - Pantallas `/clubes`, `/clubes/:id` y `/org/club` con vista previa; avatar con iniciales; enlace desde la ficha
    - _Requirements: 5.1, 5.2, 5.3, 5.4, 5.5, 5.6, 5.7, 5.8, 5.9, 5.10_
  - [x] 11.4 Escribir las pruebas de autorización de perfiles
    - Un organizador de otro club no puede editar un club ajeno
    - Los valores de universidad o rol enviados en el registro o en el perfil no cambian nada
    - _Requirements: 18.6, 18.7_
  - [x] 11.5 Implementar la Vista_Indicadores
    - `calcularIndicadores` en el core, `GET /indicadores` (solo agregados) y la pantalla con definiciones de una línea para cupo ofrecido, reserva y asistencia
    - _Requirements: 13.1, 13.2, 13.3, 13.4, 13.5_
  - [ ]* 11.6 Escribir la prueba de propiedad de conservación de indicadores
    - **Property 16: Los indicadores conservan las reservas y asistencias externas**
    - **Validates: Requirements 13.4**

- [ ] 12. UI y accesibilidad con `impeccable`
  - [ ] 12.1 Definir el Sistema_Visual
    - Ejecutar `impeccable init` (PRODUCT.md) y `shape` en modo Operate para el catálogo, la ficha y el panel
    - Crear `estilos/tokens.css` y los componentes base: `Boton`, `Campo`, `Etiqueta`, `Tarjeta`, `EstadoVacio`, `Esqueleto`, `AvisoError`, `Insignia` (Demo), `BarraNav` y `AvatarIniciales`
    - Asignar a cada universidad un color de plataforma acompañado del nombre en texto
    - _Requirements: 4.5, 5.10, 14.1, 14.2, 15.2, 15.5_
  - [ ] 12.2 Aplicar el Sistema_Visual a todas las pantallas
    - Barra inferior por rol (5 pestañas para estudiante; 4 con "Más" para organizador); aviso de acceso no permitido en rutas de organizador
    - Esqueletos de carga, estados vacíos y errores con "Reintentar"; confirmaciones en la misma pantalla
    - Etiquetas visibles y errores por campo con `aria-describedby`
    - Comportamiento del formulario: invitadas sin la universidad anfitriona, cupo externo en 0 y deshabilitado con Solo_Propia, cupo interno calculado
    - _Requirements: 1.7, 1.8, 1.10, 6.19, 6.20, 6.21, 14.3, 14.4, 14.5, 14.6, 15.3_
  - [ ] 12.3 Auditar y ajustar
    - Ejecutar `impeccable audit` a 360 px, con teclado y foco visible, y revisar el contraste de los pares de tokens
    - Crear `scripts/check-bundle.ts` (≤ 200 KB gzip) y medir Lighthouse móvil en el catálogo
    - Ejecutar `impeccable polish`
    - _Requirements: 15.1, 15.4, 15.5, 15.6, 21.2, 21.3_

- [ ] 13. README y entrega
  - [ ] 13.1 Escribir el README
    - Comandos de instalación, arranque local y reset; cuentas demo con universidad, rol y club; cómo obtener la contraseña local; cómo registrarse con dominios demo
    - Diagrama de arquitectura AWS y equivalencia local; despliegue, Prueba_Humo, eliminación, costo esperado y aviso de aprobación
    - Guion de demo de 5 minutos o menos con ambas interfaces; límites del MVP y lista de funciones para enero
    - Comando de pruebas y qué cubre cada grupo; lista de verificación manual de UI; aviso de que todo es de demostración y sin alianzas confirmadas
    - _Requirements: 19.1, 19.2, 19.3, 19.4, 19.5, 19.6, 19.7, 19.8, 19.9_
  - [ ] 13.2 Volver a desplegar y verificar
    - Si cambió la infraestructura, **pedir aprobación antes de `cdk deploy`**
    - Ejecutar `deploy:web`, restablecer los datos demo y ejecutar `smoke`
    - _Requirements: 21.4, 21.6_

- [ ] 14. Checkpoint final
  - Verificar que pasan `npm test` y la Prueba_Humo, que el README está completo y que el guion de demo funciona en AWS y en local. Preguntar al usuario si hay dudas.

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1.1"] },
    { "id": 1, "tasks": ["1.2"] },
    { "id": 2, "tasks": ["1.3"] },
    { "id": 3, "tasks": ["1.4"] },
    { "id": 4, "tasks": ["1.5"] },
    { "id": 5, "tasks": ["1.6"] },
    { "id": 6, "tasks": ["1.7"] },
    { "id": 7, "tasks": ["2"] },
    { "id": 8, "tasks": ["3.1"] },
    { "id": 9, "tasks": ["3.2"] },
    { "id": 10, "tasks": ["3.3"] },
    { "id": 11, "tasks": ["3.4"] },
    { "id": 12, "tasks": ["3.5"] },
    { "id": 13, "tasks": ["3.6"] },
    { "id": 14, "tasks": ["3.7"] },
    { "id": 15, "tasks": ["3.8"] },
    { "id": 16, "tasks": ["3.9"] },
    { "id": 17, "tasks": ["3.10"] },
    { "id": 18, "tasks": ["3.11"] },
    { "id": 19, "tasks": ["3.12"] },
    { "id": 20, "tasks": ["3.13"] },
    { "id": 21, "tasks": ["3.14"] },
    { "id": 22, "tasks": ["3.15"] },
    { "id": 23, "tasks": ["3.16"] },
    { "id": 24, "tasks": ["3.17"] },
    { "id": 25, "tasks": ["4"] },
    { "id": 26, "tasks": ["5.1"] },
    { "id": 27, "tasks": ["5.2"] },
    { "id": 28, "tasks": ["5.3"] },
    { "id": 29, "tasks": ["5.4"] },
    { "id": 30, "tasks": ["5.5"] },
    { "id": 31, "tasks": ["5.6"] },
    { "id": 32, "tasks": ["6"] },
    { "id": 33, "tasks": ["7.1"] },
    { "id": 34, "tasks": ["7.2"] },
    { "id": 35, "tasks": ["7.3"] },
    { "id": 36, "tasks": ["7.4"] },
    { "id": 37, "tasks": ["7.5"] },
    { "id": 38, "tasks": ["8"] },
    { "id": 39, "tasks": ["9.1"] },
    { "id": 40, "tasks": ["9.2"] },
    { "id": 41, "tasks": ["9.3"] },
    { "id": 42, "tasks": ["9.4"] },
    { "id": 43, "tasks": ["9.5"] },
    { "id": 44, "tasks": ["9.6"] },
    { "id": 45, "tasks": ["9.7"] },
    { "id": 46, "tasks": ["9.8"] },
    { "id": 47, "tasks": ["10"] },
    { "id": 48, "tasks": ["11.1"] },
    { "id": 49, "tasks": ["11.2"] },
    { "id": 50, "tasks": ["11.3"] },
    { "id": 51, "tasks": ["11.4"] },
    { "id": 52, "tasks": ["11.5"] },
    { "id": 53, "tasks": ["11.6"] },
    { "id": 54, "tasks": ["12.1"] },
    { "id": 55, "tasks": ["12.2"] },
    { "id": 56, "tasks": ["12.3"] },
    { "id": 57, "tasks": ["13.1"] },
    { "id": 58, "tasks": ["13.2"] },
    { "id": 59, "tasks": ["14"] }
  ]
}
```

Cada ola tiene una sola tarea a propósito: Kiro implementa en serie y Codex revisa cada commit, así nadie edita los mismos archivos en paralelo.

## Notes

- Las pruebas de propiedad obligatorias (Properties 1, 2, 6, 10, 11, 14 y 15) cubren lo que exige el Req. 18 y la lógica de cupos y conteos. Las opcionales (Properties 3, 4, 5, 7, 8, 9, 12, 13, 16 y 17) suman confianza y pueden recortarse si el plazo aprieta.
- Si el tiempo no alcanza, la fase 6 se recorta en este orden: 11.5 (indicadores), 11.3 (perfiles de club), 11.2 (Mi perfil) y 11.1 (registro). La UI básica de 12.2 y el README de 13.1 no se recortan.
- Las tareas 9.8 y 13.2 se detienen para pedir aprobación antes de crear o cambiar recursos en AWS.
- Conviene mover el proyecto fuera de OneDrive antes de la tarea 1.1.
