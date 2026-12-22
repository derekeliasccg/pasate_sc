# Design Document: Pásate MVP

## Overview

Pásate es una sola aplicación TypeScript organizada como monorepo con npm workspaces. Una web React (Vite) se publica en AWS Amplify Hosting y llama a una API HTTP (Amazon API Gateway HTTP API → AWS Lambda con Hono). La API guarda los datos en una tabla de Amazon DynamoDB y valida los tokens emitidos por un User Pool de Amazon Cognito. Toda la infraestructura se define con AWS CDK en TypeScript.

El centro del diseño es `@pasate/core`, el Modulo_Reglas: un paquete sin E/S que contiene validación, elegibilidad, precedencia de motivos, clasificación de reservas, conteos e indicadores. Lo usan la Lambda, el servidor local, los disparadores de Cognito, la Identidad_Local y la web, para que las reglas que ve el usuario sean las mismas que aplica el servidor.

La demo se ensaya en local con DynamoDB Local (Docker), un servidor Node que monta la misma app Hono y una Identidad_Local que reemplaza a Cognito con las mismas reglas de dominio y rol.

### Decisiones clave

| Decisión | Elegida | Alternativas evaluadas | Motivo |
|---|---|---|---|
| Forma del repo | Monorepo npm workspaces: `core`, `api`, `web`, `infra`, `scripts` | Repos separados | Un solo `npm install`, un solo `npm test` y tipos compartidos entre web y API |
| Web | React + Vite + React Router, SPA estática | Next.js en Amplify (SSR) | La SPA estática no necesita cómputo en Amplify, cabe en el presupuesto de JS y es simple de desplegar sin Git |
| Hosting | Amplify Hosting clásico (`AWS::Amplify::App` y `Branch`) creado con CDK y desplegado manualmente con `create-deployment` | Amplify Gen 3 (`aws amplifygen3`, `amplify.jsonc`) | Gen 3 trae su propio backend (Postgres + RLS) y no admite cabeceras HTTP en `amplify.jsonc`. El Req. 16.11 exige CSP, HSTS y frame-ancestors, y el Req. 16.1 exige todo en CDK. Amplify clásico admite `customHeaders` y reglas SPA |
| API | Una Lambda "lambdalith" con Hono detrás de HTTP API (payload v2) | Una Lambda por ruta | La misma app Hono corre en Lambda y en Node local, sin código duplicado. Los permisos mínimos se aplican por función (API, pre-registro, post-confirmación) |
| Autorización | Autorizador JWT de HTTP API con emisor y audiencia del User Pool | Autorizador Lambda; verificación solo en código | El autorizador lo gestiona AWS y la Lambda recibe solo solicitudes con token válido. En local, el middleware verifica el token de la Identidad_Local |
| Identidad | Cognito User Pool (plan Lite), cliente público sin secreto con SRP | Sesiones propias en DynamoDB | Decisión del usuario: servicio gestionado y buena práctica de AWS |
| Datos de autorización | `Registro_Cuenta` en DynamoDB, indexado por `sub` | Atributos personalizados o grupos de Cognito | Una sola fuente de verdad que el cliente no puede escribir, y no requiere el plan de pago para personalizar el token de acceso |
| Datos | Una tabla DynamoDB bajo demanda con 2 GSI (diseño de tabla única) | Varias tablas | Las transacciones de reserva tocan evento y reserva en la misma tabla, con menos recursos e IAM más simple |
| Atomicidad | `TransactWriteItems` con 2 operaciones condicionadas: `Put` de la reserva con `attribute_not_exists` y `Update` del contador de la bolsa con `contador < capacidad AND inicio > ahora` | Bloqueos optimistas con versión | DynamoDB garantiza el todo o nada y que la condición se evalúe en el mismo instante que la escritura |
| Validación | Esquemas zod en `core`, compartidos por web y API | Validación duplicada | La web muestra los mismos errores por campo que devuelve la API |
| Pruebas | Vitest + fast-check (PBT) + `aws-cdk-lib/assertions` + DynamoDB Local | Jest; Playwright | Un solo runner. El flujo de extremo a extremo se prueba por HTTP contra el servidor local, sin navegador automatizado |
| Región | us-east-1 | sa-east-1 | Todos los servicios disponibles y precios más bajos; latencia aceptable desde Guayaquil |

### Skills aplicadas

`aws-cdk`, `aws-serverless`, `aws-database`, `aws-auth`, `aws-iam`, `aws-amplify`, `aws-sdk-js-v3-usage`, `aws-billing-and-cost-management` (revisión de costo antes de desplegar) e `impeccable` (UX móvil, modo *Operate*).

## Architecture

### Vista en AWS

```mermaid
flowchart LR
  U[Navegador móvil] -->|HTTPS| AMP[Amplify Hosting<br/>SPA + cabeceras de seguridad]
  U -->|SRP sign-up / sign-in<br/>RevokeToken| COG[Cognito User Pool<br/>cliente público sin secreto]
  COG -->|PreSignUp| PRE[Lambda pre-registro]
  COG -->|PostConfirmation| POST[Lambda post-confirmación]
  U -->|Bearer Token_Acceso| APIGW[API Gateway HTTP API<br/>autorizador JWT + throttling + CORS]
  APIGW --> API[Lambda API<br/>Hono + @pasate/core]
  API --> DDB[(DynamoDB<br/>tabla Pasate + GSI1 + GSI2)]
  PRE -->|GetItem contador| DDB
  POST -->|PutItem Registro_Cuenta<br/>UpdateItem contador| DDB
  API --> CW[CloudWatch Logs 14 d]
  APIGW --> CW
  CW --> AL[Alarmas 5xx / errores] --> SNS[SNS correo]
  BUD[AWS Budgets 5 USD] --> MAIL[Correo]
```

### Vista local

```mermaid
flowchart LR
  B[Navegador] --> VITE[Vite dev server :5173<br/>proxy /api]
  VITE --> NODE[Servidor Node :3001<br/>misma app Hono]
  NODE --> IL[Identidad_Local<br/>/local/auth/*<br/>JWT HS256 de proceso]
  NODE --> DDBL[(DynamoDB Local<br/>Docker :8000)]
  IL --> DDBL
```

Las dos vistas comparten `@pasate/core` y `createApp(deps)` de `@pasate/api`. Solo cambian dos adaptadores: el de identidad (claims del autorizador o JWT local) y el endpoint de DynamoDB.

### Flujo de reserva

```mermaid
sequenceDiagram
  participant W as Pasate_Web
  participant A as Lambda API
  participant C as @pasate/core
  participant D as DynamoDB
  W->>A: POST /eventos/{id}/reservas (Bearer)
  A->>D: GetItem USER#sub (Registro_Cuenta) + GetItem EVENT#id
  A->>C: evaluarElegibilidad(cuenta, evento, yaReservado=false, ahora)
  alt motivo de política o rol
    C-->>A: NO_ES_ESTUDIANTE / SOLO_UNIVERSIDAD_ANFITRIONA / UNIVERSIDAD_NO_INVITADA
    A-->>W: 403 Respuesta_Error
  else elegible por política
    A->>D: TransactWriteItems[Put RES#sub si no existe, Update META si contador < capacidad y inicio > ahora]
    alt éxito
      A-->>W: 201 reserva + Sede + Instrucciones + Enlace
    else ConditionalCheckFailed
      A->>D: Releer evento y reserva
      A->>C: evaluarElegibilidad(..., ahora)
      A-->>W: 409 YA_RESERVADO / EVENTO_INICIADO / CUPOS_*_AGOTADOS
    else TransactionConflict
      A->>A: Reintento con espera aleatoria (máx. 5)
    end
  end
```

### Flujo de registro (AWS)

```mermaid
sequenceDiagram
  participant W as Pasate_Web
  participant G as Cognito
  participant P as Pre-registro
  participant Q as Post-confirmación
  participant D as DynamoDB
  participant A as API
  W->>W: Validar formulario con esquema zod (core)
  W->>G: signUp(correo, contraseña, nombre, apellido)
  G->>P: PreSignUp_SignUp
  P->>P: validarCorreoAutoRegistro(correo)
  P->>D: UpdateItem COUNTER#REGISTROS +1 si valor < tope
  alt dominio no permitido o tope alcanzado
    P-->>G: Error "DOMINIO_NO_PERMITIDO" / "TOPE_REGISTROS"
    G-->>W: UserLambdaValidationException
  else permitido
    P-->>G: autoConfirmUser = true
    G->>Q: PostConfirmation_ConfirmSignUp
    Q->>D: Put USER#sub (si no existe)
    G-->>W: registro completo
    W->>G: signIn (SRP)
    W->>A: PUT /yo/perfil (carrera, semestre)
  end
```

## Components and Interfaces

### Estructura del repositorio

```
pasate/
  package.json              # workspaces, scripts raíz
  tsconfig.base.json
  vitest.workspace.ts
  docker-compose.yml        # DynamoDB Local
  .env.example              # marcadores, sin secretos
  AGENTS.md                 # reglas para Codex CLI
  .kiro/steering/pasate.md  # reglas para Kiro (mismo contenido base)
  docs/reviews/             # único lugar donde escribe Codex
  packages/
    core/src/               # Modulo_Reglas, sin E/S
    api/src/                # Hono, repositorio, identidad, handlers, triggers
    web/src/                # React SPA
  infra/                    # CDK app + pruebas de aserciones
  scripts/                  # seed, reset, deploy-web, smoke, check-bundle
```

### `@pasate/core` (Modulo_Reglas)

Todas las funciones son puras y reciben `ahora: Date` cuando dependen del tiempo (Req. 8.14).

```ts
// tipos.ts
type Universidad = 'ESPOL' | 'UG' | 'UCSG';
type Rol = 'ESTUDIANTE' | 'ORGANIZADOR';
type Politica = 'SOLO_PROPIA' | 'INVITADAS' | 'PUBLICO_GENERAL';
type Modalidad = 'PRESENCIAL' | 'VIRTUAL' | 'HIBRIDA';
type TipoClub = 'CLUB' | 'CAPITULO' | 'RAMA' | 'ASOCIACION';
type TipoReserva = 'INTERNA' | 'EXTERNA';
type Motivo =
  | 'NO_ES_ESTUDIANTE' | 'EVENTO_INICIADO' | 'SOLO_UNIVERSIDAD_ANFITRIONA'
  | 'UNIVERSIDAD_NO_INVITADA' | 'YA_RESERVADO'
  | 'CUPOS_INTERNOS_AGOTADOS' | 'CUPOS_EXTERNOS_AGOTADOS';

interface CuentaAutorizada { sub: string; universidad: Universidad; rol: Rol; clubId?: string }
interface EstadoCupos { reservasInternas: number; reservasExternas: number }
type Elegibilidad =
  | { estado: 'PUEDE_RESERVAR'; tipo: TipoReserva; disponibles: number }
  | { estado: 'YA_RESERVADO' }
  | { estado: 'NO_PUEDE_RESERVAR'; motivo: Motivo; texto: string; disponibles: number | null };

// dominios.ts
const DOMINIOS_PERMITIDOS: Readonly<Record<string, Universidad>>;
function universidadDeCorreo(correo: string): Universidad | null;          // minúsculas, dominio exacto
function registroDesdeAutoRegistro(sub: string, correo: string, nombre: string, apellido: string): RegistroCuenta; // rol ESTUDIANTE

// elegibilidad.ts
function clasificar(universidadEstudiante: Universidad, anfitriona: Universidad): TipoReserva;
function evaluarElegibilidad(c: CuentaAutorizada, e: Evento, cupos: EstadoCupos, yaReservado: boolean, ahora: Date): Elegibilidad;
const ORDEN_MOTIVOS: readonly Motivo[];                                     // Req. 8.9
const ESTADO_HTTP_MOTIVO: Readonly<Record<Motivo, 403 | 409>>;              // Req. 8.10
const TEXTO_MOTIVO: Readonly<Record<Motivo, (e: Evento) => string>>;        // p. ej. "Solo para estudiantes de ESPOL"

// capacidad.ts
function cupoInterno(e: Evento): number;                                    // aforo - cupoExterno
function capacidadDeBolsa(e: Evento, tipo: TipoReserva): number;

// visibilidad.ts
function puedeVerEnlace(c: CuentaAutorizada, e: Evento, tieneReserva: boolean): boolean;
function proyectarEstudianteParaOrganizador(r: RegistroCuenta): { nombre: string; apellido: string; universidad: Universidad; carrera: string };

// catalogo.ts
function filtrarCatalogo(eventos: Evento[], ahora: Date, universidad?: Universidad): Evento[]; // fin > ahora, orden por inicio
function particionarPorMomento(eventos: Evento[], ahora: Date): { proximos: Evento[]; pasados: Evento[] };

// conteos.ts
interface ConteosEvento {
  ofrecidos: number; reservasExternas: number; asistenciasExternas: number;
  porUniversidad: Record<Universidad, { reservas: number; asistencias: number }>;
  internas: { reservas: number; asistencias: number };
}
function calcularConteosEvento(e: Evento, reservas: Reserva[]): ConteosEvento;
function sumarConteos(lista: ConteosEvento[]): ConteosEvento;              // resumen del club
function calcularIndicadores(eventos: Evento[], reservas: Reserva[]): Indicadores; // anfitriona vs visitante

// tiempo.ts  (Guayaquil = UTC-5 fijo)
function instanteDesdeLocal(fecha: string /*YYYY-MM-DD*/, hora: string /*HH:mm*/): Date;
function partesLocales(instante: Date): { fecha: string; hora: string };
function formatearFechaHora(instante: Date): string;                       // Intl es-EC, America/Guayaquil

// destino.ts
function sanitizarDestino(destino: string | null): string;                 // ruta interna o "/"

// validacion.ts (zod)
const EsquemaEventoNuevo, EsquemaRegistro, EsquemaPerfilEstudiante, EsquemaPerfilClub;
function aErroresDeCampo(error: ZodError): { campo: string; mensaje: string }[];

// errores.ts
class ErrorPasate extends Error { codigo: string; estado: number; campos?: CampoError[] }
function aRespuestaError(e: unknown, idSolicitud: string): { estado: number; cuerpo: RespuestaError };

// iniciales.ts
function iniciales(nombre: string): string;                                 // avatar del club
```

Algoritmo de `evaluarElegibilidad`, que replica el orden del Req. 8.9:

```ts
function evaluarElegibilidad(c, e, cupos, yaReservado, ahora) {
  const tipo = clasificar(c.universidad, e.universidadAnfitriona);
  const disp = capacidadDeBolsa(e, tipo) - (tipo === 'INTERNA' ? cupos.reservasInternas : cupos.reservasExternas);
  const no = (m: Motivo) => ({ estado: 'NO_PUEDE_RESERVAR', motivo: m, texto: TEXTO_MOTIVO[m](e), disponibles: c.rol === 'ESTUDIANTE' ? disp : null });
  if (c.rol !== 'ESTUDIANTE') return no('NO_ES_ESTUDIANTE');
  if (e.inicio <= ahora) return no('EVENTO_INICIADO');
  if (tipo === 'EXTERNA' && e.politica === 'SOLO_PROPIA') return no('SOLO_UNIVERSIDAD_ANFITRIONA');
  if (tipo === 'EXTERNA' && e.politica === 'INVITADAS' && !e.invitadas.includes(c.universidad)) return no('UNIVERSIDAD_NO_INVITADA');
  if (yaReservado) return { estado: 'YA_RESERVADO' };          // la API lo traduce a YA_RESERVADO al reservar
  if (disp <= 0) return no(tipo === 'INTERNA' ? 'CUPOS_INTERNOS_AGOTADOS' : 'CUPOS_EXTERNOS_AGOTADOS');
  return { estado: 'PUEDE_RESERVAR', tipo, disponibles: disp };
}
```

### `@pasate/api`

```ts
interface Dependencias {
  repo: Repositorio;                          // DynamoDB o memoria
  identidad: ResolutorIdentidad;              // (c: Context) => Promise<string /*sub*/ | null>
  reloj: () => Date;
  log: Logger;                                // JSON, sin PII (Req. 16.10)
  origenWeb: string;                          // CORS en local
}
function createApp(deps: Dependencias): Hono;

interface Repositorio {
  obtenerCuenta(sub: string): Promise<RegistroCuenta | null>;
  guardarPerfil(sub: string, cambios: PerfilEditable): Promise<RegistroCuenta>;
  crearCuentaSiNoExiste(r: RegistroCuenta): Promise<boolean>;
  listarClubes(universidad?: Universidad): Promise<Club[]>;
  obtenerClub(id: string): Promise<Club | null>;
  guardarPerfilClub(id: string, cambios: PerfilClubEditable): Promise<Club>;
  crearEvento(e: Evento): Promise<void>;
  obtenerEvento(id: string): Promise<(Evento & EstadoCupos) | null>;
  listarEventos(): Promise<(Evento & EstadoCupos)[]>;               // GSI1 EVENTS
  listarEventosDeClub(clubId: string): Promise<(Evento & EstadoCupos)[]>;
  reservar(e: Evento, c: CuentaAutorizada, tipo: TipoReserva, ahora: Date): Promise<ResultadoReserva>;
  listarReservasDeEvento(eventoId: string): Promise<Reserva[]>;
  listarReservasDeEstudiante(sub: string): Promise<Reserva[]>;      // GSI2 USER#sub
  marcarAsistencia(eventoId: string, reservaId: string, ahora: Date): Promise<'MARCADA' | 'YA_MARCADA' | 'NO_EXISTE'>;
  obtenerCuentas(subs: string[]): Promise<RegistroCuenta[]>;        // BatchGetItem
  listarTodoParaIndicadores(): Promise<{ eventos: Evento[]; reservas: Reserva[] }>;
}
type ResultadoReserva = { ok: true; reserva: Reserva } | { ok: false; causa: 'DUPLICADA' | 'CONDICION_EVENTO' };
```

Middleware, en orden: `idSolicitud` (UUID por solicitud, en cabecera `x-id-solicitud`) → registro de logs → manejo de errores (`aRespuestaError`, Req. 20) → autenticación (`identidad`, 401 si es nulo) → carga de `Registro_Cuenta` (403 `CUENTA_SIN_REGISTRO` si no existe) → ruta. Ninguna ruta lee universidad, rol, club ni sub del cuerpo, la consulta o las cabeceras (Req. 1.6). Los esquemas zod usan `.strip()` para descartar las claves desconocidas.

#### Rutas

| Método y ruta | Rol | Descripción | Req. |
|---|---|---|---|
| `GET /salud` | público | Estado de salud, sin autorizador | 16.4 |
| `GET /yo` | cualquiera | Cuenta, Universidad, Rol, Club, Perfil_Usuario | 1.5, 1.9, 3 |
| `PUT /yo/perfil` | cualquiera | Edita el perfil propio (campos según rol) | 3.5–3.7 |
| `GET /eventos?universidad=` | cualquiera | Catálogo con `elegibilidad` por evento | 7.2–7.6 |
| `GET /eventos/:id` | cualquiera | Ficha con elegibilidad; `enlaceAcceso` solo si `puedeVerEnlace` | 7.5, 7.10 |
| `POST /eventos` | organizador | Publica en el club de la sesión | 6 |
| `POST /eventos/:id/reservas` | estudiante | Reserva atómica | 8, 9 |
| `GET /yo/reservas` | estudiante | Mis_Reservas con datos de acceso | 10 |
| `GET /club/eventos` | organizador | Eventos del club, próximos y pasados, con conteos y resumen | 11.1, 12.8 |
| `GET /club/eventos/:id/reservas` | organizador anfitrión | Reservas (proyección mínima) y conteos del evento | 11.2, 12.1–12.7 |
| `PUT /club/eventos/:id/reservas/:reservaId/asistencia` | organizador anfitrión | Marca idempotente | 11.5–11.8 |
| `GET /clubes?universidad=` | cualquiera | Lista de clubes | 5.2 |
| `GET /clubes/:id` | cualquiera | Perfil_Publico_Club con eventos próximos | 5.1 |
| `PUT /club/perfil` | organizador | Edita el perfil del club de la sesión | 5.5–5.9 |
| `GET /indicadores` | cualquiera | Agregados ODS 4 | 13 |
| `POST /local/auth/registro`, `/login`, `/logout` | público, solo local | Identidad_Local | 17.3 |

`reservaId` es el `sub` del estudiante. Hay una sola reserva por estudiante y evento, y el organizador nunca ve correos.

#### Adaptadores de identidad

- **AWS (`identidad/apigw.ts`):** lee `event.requestContext.authorizer.jwt.claims` del payload v2 y comprueba `token_use === 'access'` y `client_id` igual al configurado, como defensa adicional al autorizador JWT.
- **Local (`identidad/local.ts`):** verifica un JWT HS256 firmado con una clave aleatoria generada al arrancar el proceso, nunca guardada en disco ni en el repositorio. Las rutas `/local/auth/*` guardan usuarios en DynamoDB Local con hash `scrypt` de `node:crypto`, y aplican `universidadDeCorreo`, el tope de registros y `registroDesdeAutoRegistro` del core (Req. 17.3).
- **Guardia (Req. 17.6):** `local.ts` lanza error si `PASATE_IDENTIDAD=local` y existe `AWS_LAMBDA_FUNCTION_NAME`, o si `PASATE_ENTORNO !== 'local'`. El handler de Lambda no importa el módulo local.

#### Disparadores de Cognito

- `triggers/preRegistro.ts`: para `PreSignUp_SignUp`, primero valida el correo (`validarCorreoAutoRegistro`) y después reserva la plaza con un `UpdateItem` condicional atómico sobre `COUNTER#REGISTROS` (`SET valor = if_not_exists(valor, 0) + 1` si `attribute_not_exists(valor) OR valor < tope`, con `PASATE_TOPE_REGISTROS`, 300 por defecto). Si no pasa, lanza `Error('DOMINIO_NO_PERMITIDO: …')` o `Error('TOPE_REGISTROS: …')`; si pasa, fija `autoConfirmUser = true`. Para `PreSignUp_AdminCreateUser` (seed) solo valida el dominio y no consume plaza. No marca el correo como verificado. El contador cuenta altas admitidas: un alta admitida que Cognito o la post-confirmación no completan deja la plaza consumida (se puede perder una plaza, nunca superar el tope); `reset:aws` lo vuelve a 0.
- `triggers/postConfirmacion.ts`: solo para `PostConfirmation_ConfirmSignUp`. Escribe `Registro_Cuenta` con `attribute_not_exists(PK)`, así que nunca sobrescribe un organizador del seed; no toca el contador. Reintenta los errores transitorios y, si no puede escribir, registra el error sin datos personales y lo relanza. Si la Cuenta ya quedó confirmada sin Registro_Cuenta, la API le responde 403 `CUENTA_SIN_REGISTRO` y `reset:aws` la borra.

### `@pasate/web`

- **Autenticación (`auth/`):** interfaz `ClienteAuth { registrar, iniciarSesion, cerrarSesion, obtenerTokenAcceso }`. Hay dos implementaciones, elegidas con `VITE_MODO_IDENTIDAD`:
  - `cognito`: `aws-amplify/auth` (v6, importación modular) con `cognitoUserPoolsTokenProvider.setKeyValueStorage(new CookieStorage({ secure: true, sameSite: 'strict', expires: 1 }))` (Req. 1.3). `cerrarSesion` llama a `signOut()`, que revoca el Token_Refresco (Req. 1.12).
  - `local`: usa `/local/auth/*` y guarda el token en una cookie con los mismos atributos.
  - `obtenerTokenAcceso` devuelve `null` solo si no hay sesión (sin tokens, `UserUnAuthenticatedException` o refresco rechazado con `NotAuthorizedException`). Ante un fallo temporal (red, descarga de Amplify u otro error) lanza `ErrorSesionTemporal` y no toca las cookies.
- **Cliente HTTP (`api/cliente.ts`):** agrega `Authorization: Bearer`, interpreta `Respuesta_Error` y expone `{ ok, datos } | { ok: false, error }`. Con `ErrorSesionTemporal` no envía la solicitud y devuelve `SIN_CONEXION`, que la pantalla muestra con "Reintentar". En el arranque, la Sesion queda en error con reintento en vez de ir a `/ingresar`. Solo "no hay sesión" o un 401 real de la API cierran la sesión.
- **Rutas y guardas:** `<RutaProtegida rol="ORGANIZADOR">` consulta `GET /yo`; no usa un rol guardado (Req. 1.9). Sin sesión redirige a `/ingresar?destino=…`, y el destino pasa por `sanitizarDestino` (Req. 7.12, 7.13).

| Ruta | Interfaz | Pantalla |
|---|---|---|
| `/ingresar`, `/registro` | pública | Inicio de sesión y registro con aviso de demo |
| `/catalogo` | ambas | Catálogo con filtro por universidad |
| `/eventos/:id` | ambas | Ficha_Evento (sin botón de reservar para organizador) |
| `/mis-reservas` | estudiante | Mis_Reservas |
| `/clubes`, `/clubes/:id` | ambas | Lista y Perfil_Publico_Club |
| `/indicadores` | ambas | Vista_Indicadores |
| `/perfil` | ambas | Mi_Perfil con campos según rol |
| `/org/eventos` | organizador | Mis eventos (próximos/pasados) y resumen del club |
| `/org/eventos/nuevo` | organizador | Formulario en 3 secciones |
| `/org/eventos/:id` | organizador | Reservas, marca de asistencia y conteos |
| `/org/club` | organizador | Perfil_Privado_Club con vista previa |

- **Navegación móvil:** barra inferior fija. El estudiante tiene 5 pestañas (Catálogo, Reservas, Clubes, Indicadores, Perfil). El organizador tiene 4 (Eventos, Publicar, Mi club, Más), y "Más" contiene Catálogo, Indicadores y Perfil. Desde 768 px la navegación pasa a la parte superior.
- **Nota de alcance de la entrega (tarea 12.2):** Clubes, Indicadores y Mi club (Req. 5 y 13) quedan fuera de esta entrega, así que se quitan del menú y no hay pantallas "Próximamente". Las rutas `/clubes`, `/clubes/:id`, `/indicadores` y `/org/club` no existen y caen en "Página no encontrada". Menú del estudiante: Catálogo, Mis reservas y Mi perfil. Menú del organizador: Mis eventos, Publicar evento, Catálogo y Mi perfil (cuatro destinos, sin "Más"). En Mi perfil el club del organizador es texto de solo lectura y en la Ficha_Evento el nombre del club no es un enlace. Esto sustituye lo que dicen la tabla de rutas y la navegación móvil de arriba y los criterios 1.7, 1.8, 5.2, 5.3 y 13 de `requirements.md`, que no se modifica; se retoman si se implementan 11.3 a 11.5.
- **Sistema_Visual (`estilos/tokens.css`):** propiedades CSS para color, tipografía, espaciado (escala de 4 px), radios, sombras y `--tactil-min: 44px`. Cada universidad tiene un color de plataforma (no institucional), siempre acompañado del nombre en texto. Las pantallas usan CSS Modules sobre los tokens, sin framework CSS. Los componentes base son `Boton`, `Campo`, `Etiqueta`, `Tarjeta`, `EstadoVacio`, `Esqueleto`, `AvisoError`, `Insignia`, `BarraNav` y `AvatarIniciales`.
- **Proceso de UI con `impeccable`:** `init` (PRODUCT.md) → `shape` en modo Operate para catálogo, ficha y panel → implementación → `audit` (accesibilidad, 360 px, contraste) → `polish`. La estética concreta (tipografía, paleta) se decide en `shape`, dentro de los tokens.

### `infra` (CDK)

Una pila `PasateStack` (demo; sin protección de terminación para permitir `cdk destroy`, Req. 16.15):

| Construct | Configuración |
|---|---|
| `dynamodb.TableV2` `Pasate` | `PK`/`SK` string, `GSI1PK`/`GSI1SK`, `GSI2PK`/`GSI2SK`; facturación bajo demanda; cifrado propiedad de AWS; `RemovalPolicy.DESTROY` |
| `cognito.UserPool` | `selfSignUpEnabled`, `signInAliases.email`, `given_name`/`family_name` requeridos, política de contraseña (10, minúscula, dígito), `accountRecovery: NONE`, `featurePlan: LITE`, triggers pre/post, `RemovalPolicy.DESTROY` |
| `UserPoolClient` | sin secreto, `authFlows.userSrp`, `preventUserExistenceErrors`, `enableTokenRevocation`, acceso e ID 60 min, refresco 8 h, `writeAttributes`/`readAttributes` solo `email`, `givenName`, `familyName` |
| `NodejsFunction` x3 | Node.js 22, arm64, esbuild, `LogGroup` propio con retención de 14 días. API: 512 MB, 10 s. Triggers: 256 MB, 5 s |
| IAM | API: `GetItem`, `PutItem`, `UpdateItem`, `Query`, `BatchGetItem` y `TransactWriteItems` (implícito en las acciones) sobre la tabla y sus índices; `Scan` se añade con `GET /indicadores` (tarea 11.5), no antes. Pre-registro: `UpdateItem` con `dynamodb:LeadingKeys = COUNTER#REGISTROS`. Post-confirmación: `PutItem` con `LeadingKeys` en `USER#*` |
| `apigwv2.HttpApi` | `HttpJwtAuthorizer` (emisor del pool, audiencia = client id) como autorizador por defecto, salvo `GET /salud`; CORS solo para el dominio de Amplify; `$default` con throttling (tasa 20 rps, ráfaga 40); logs de acceso sin IP de origen |
| `amplify.CfnApp` + `CfnBranch main` | Plataforma `WEB`; regla SPA (`/<*>` → `/index.html` 200 para rutas sin extensión); `customHeaders` con la CSP base (`default-src 'self'; connect-src 'self' https://*.execute-api.us-east-1.amazonaws.com https://cognito-idp.us-east-1.amazonaws.com; frame-ancestors 'none'; base-uri 'self'; form-action 'self'`), HSTS, `X-Content-Type-Options: nosniff`, `Referrer-Policy`. La `connect-src` exacta la da el meta CSP del build (ver abajo) |
| `cloudwatch.Alarm` x2 + `sns.Topic` | API `5xx` ≥ 1 en 5 min y `Errors` de Lambda ≥ 1 en 5 min. Suscripción de correo desde el contexto `alertEmail`, que no se guarda en el repo |
| `budgets.CfnBudget` | Mensual de costo, `presupuestoUsd` (5 por defecto), notificación `ACTUAL > 80 %` al mismo correo. `CostTypes` con `IncludeCredit: false` e `IncludeRefund: false`: los créditos y reembolsos no descuentan el gasto, así que la alerta refleja el consumo real aunque la cuenta tenga créditos. Sin filtros, cubre el costo de toda la cuenta, no solo el de Pásate |
| `Tags.of(app)` | `Proyecto=Pasate`, `Entorno=<contexto>` |
| Salidas | `ApiUrl`, `UserPoolId`, `UserPoolClientId`, `AmplifyAppId`, `WebUrl`, `TableName` |

El origen de Amplify (`https://main.<appId>.amplifyapp.com`) se arma con tokens de la misma pila para el CORS de la HTTP API.

**CSP en dos capas.** Si la cabecera CSP de Amplify nombrara la URL de la API habría un ciclo en la pila: la HTTP API depende de la app de Amplify (origen de CORS) y la app dependería de la API. Por eso:

- La cabecera de Amplify (CDK) es la base: todas las directivas, incluida `frame-ancestors 'none'`, que no funciona en un meta, y una `connect-src` que admite cualquier execute-api de la región.
- El build de la web (plugin de `vite.config.ts`, `src/csp.ts`) inserta al inicio de `index.html` un `<meta http-equiv="Content-Security-Policy">` que solo declara `connect-src`. En modo cognito incluye `'self'`, el origen exacto de `VITE_API_URL` y `https://cognito-idp.<región>.amazonaws.com`. En modo local, solo `'self'` (con el proxy `/api`; si `VITE_API_URL` local es absoluta, también su origen). El servidor de desarrollo de Vite no lo inserta.
- Con dos políticas el navegador exige ambas, así que la `connect-src` efectiva es la intersección: `'self'`, la API de esta pila y Cognito.
- `scripts/deploy-web.ts` comprueba que el `index.html` del zip trae ese meta con la `ApiUrl` de las salidas y no publica si falta.

Se descartaron dos alternativas. Separar la API en otra pila no rompe el ciclo, porque el CORS de la API sigue necesitando el dominio de Amplify y la CSP la URL de la API. Ajustar las cabeceras de Amplify después del despliegue con un recurso personalizado o desde la consola deja la configuración real distinta de la plantilla (drift).

### Scripts

| Script | Función |
|---|---|
| `scripts/datos-demo.ts` | Dataset único (universidades, clubes con 2+ tipos, cuentas, eventos con fechas relativas a `ahora`) |
| `scripts/seed.ts --destino local\|aws` | Local: crea la tabla si falta, escribe el dataset y los usuarios de la Identidad_Local. AWS: `AdminCreateUser` (`MessageAction=SUPPRESS`) + `AdminSetUserPassword` permanente con `PASATE_DEMO_PASSWORD`, y luego escribe `Registro_Cuenta` con el `sub` devuelto |
| `scripts/reset.ts --destino local\|aws` | Borra los ítems que no son del seed y los usuarios con `creadoPorRegistro`, y vuelve a ejecutar el seed (Req. 4.11) |
| `scripts/deploy-web.ts` | Lee las salidas de la pila, genera `packages/web/.env.production`, ejecuta `vite build`, comprime `dist` y ejecuta `amplify create-deployment` → `PUT` del zip → `start-deployment` |
| `scripts/smoke.ts` | Prueba_Humo contra AWS (Req. 21.4–21.6) |
| `scripts/check-bundle.ts` | Suma el JS inicial de `dist` comprimido con gzip y falla si supera 200 KB (Req. 21.3) |
| `scripts/dev.ts` | Arranca el servidor local y Vite con `child_process` |

## Data Models

### Tabla `Pasate` (tabla única)

| Entidad | PK | SK | GSI1PK / GSI1SK | GSI2PK / GSI2SK | Atributos principales |
|---|---|---|---|---|---|
| Registro_Cuenta | `USER#<sub>` | `PERFIL` | — | — | `entidad='CUENTA'`, `correo`, `nombre`, `apellido`, `universidad`, `rol`, `clubId?`, `carrera?`, `semestre?`, `intereses[]`, `presentacion?`, `esDemo`, `creadoPorRegistro` |
| Club | `CLUB#<id>` | `PERFIL` | `CLUBES` / `<universidad>#<nombre>` | — | `entidad='CLUB'`, `nombre`, `tipo`, `universidad`, `descripcion`, `enlaces[]`, `correoContacto?`, `esDemo` |
| Evento | `EVENT#<id>` | `META` | `EVENTOS` / `<inicioISO>#<id>` | `CLUB#<clubId>` / `<inicioISO>#<id>` | `entidad='EVENTO'`, `titulo`, `descripcion`, `facilitador{nombre,resena}`, `inicio`, `fin`, `modalidad`, `sede{campus,lugar}?`, `enlaceAcceso?`, `instrucciones`, `aforo`, `politica`, `invitadas[]`, `cupoExterno`, `clubId`, `universidadAnfitriona`, `reservasInternas`, `reservasExternas`, `esDemo` |
| Reserva | `EVENT#<id>` | `RES#<sub>` | — | `USER#<sub>` / `<inicioISO>#<eventoId>` | `entidad='RESERVA'`, `eventoId`, `sub`, `universidadEstudiante`, `universidadAnfitriona`, `tipo`, `creadaEn`, `asistenciaEn?`, `esDemo` |
| Contador | `COUNTER#REGISTROS` | `TOTAL` | — | — | `valor` |
| Usuario local (solo local) | `LOCALAUTH#<correo>` | `CRED` | — | — | `sub`, `hash`, `sal` |

`inicio` y `fin` se guardan como ISO 8601 UTC. La universidad del estudiante se copia en la reserva al crearla, para que los conteos no dependan de lecturas adicionales; los eventos no son editables y la universidad de una cuenta tampoco cambia.

### Patrones de acceso

| Necesidad | Operación |
|---|---|
| Autorizar una solicitud | `GetItem USER#sub / PERFIL` |
| Catálogo | `Query GSI1 EVENTOS` + `Query GSI2 USER#sub` (reservas propias) |
| Ficha | `GetItem EVENT#id / META` + `GetItem EVENT#id / RES#sub` |
| Reservar | `TransactWriteItems` (ver abajo) |
| Mis reservas | `Query GSI2 USER#sub` + `BatchGetItem` de los eventos |
| Mis eventos | `Query GSI2 CLUB#clubId` |
| Reservas y conteos de un evento | `Query PK=EVENT#id, SK begins_with RES#` + `BatchGetItem` de las cuentas |
| Marcar asistencia | `UpdateItem EVENT#id / RES#sub` condicionado |
| Lista de clubes | `Query GSI1 CLUBES` (con `begins_with <universidad>#` si hay filtro) |
| Indicadores | `Scan` con filtro `entidad IN (EVENTO, RESERVA)`; aceptable para el volumen de la demo, con agregados precalculados previstos para enero |

### Transacción de reserva

```ts
const campo = tipo === 'INTERNA' ? 'reservasInternas' : 'reservasExternas';
const capacidad = capacidadDeBolsa(evento, tipo);
TransactWriteItems([
  { Put: { Item: reserva /* PK EVENT#id, SK RES#sub */,
           ConditionExpression: 'attribute_not_exists(PK)' } },
  { Update: { Key: { PK: `EVENT#${id}`, SK: 'META' },
              UpdateExpression: `SET ${campo} = ${campo} + :uno`,
              ConditionExpression: `${campo} < :capacidad AND inicio > :ahora`,
              ExpressionAttributeValues: { ':uno': 1, ':capacidad': capacidad, ':ahora': ahora.toISOString() } } },
]);
```

- `CancellationReasons[0] = ConditionalCheckFailed` → `YA_RESERVADO`.
- `CancellationReasons[1] = ConditionalCheckFailed` → releer el evento y llamar a `evaluarElegibilidad` para elegir entre `EVENTO_INICIADO`, `CUPOS_INTERNOS_AGOTADOS` y `CUPOS_EXTERNOS_AGOTADOS`.
- `TransactionConflict` → reintentar hasta 5 veces con espera aleatoria de 20–200 ms. Si se agotan los intentos, responder 503 `CONFLICTO_TEMPORAL`. Esto es muy improbable con el volumen de la demo, y la prueba de concurrencia verifica que no impide el resultado exacto de min(N, K).

### Marca de asistencia

```ts
UpdateItem({ Key: { PK: `EVENT#${id}`, SK: `RES#${reservaId}` },
  UpdateExpression: 'SET asistenciaEn = :ahora',
  ConditionExpression: 'attribute_exists(PK) AND attribute_not_exists(asistenciaEn)' });
// ConditionalCheckFailed → GetItem: si no existe → 404; si existe → 200 { cambiado: false }
```

Los conteos se calculan siempre desde las reservas guardadas (Req. 12.5); los contadores de `META` solo controlan la capacidad.

## Error Handling

Todas las respuestas de error usan `Respuesta_Error`:

```json
{ "codigo": "UNIVERSIDAD_NO_INVITADA", "mensaje": "Este evento admite estudiantes de ESPOL y UCSG.", "idSolicitud": "3f6c…", "campos": [] }
```

| Código | Estado | Cuándo |
|---|---|---|
| `NO_AUTENTICADO` | 401 | Sin token válido (en AWS lo responde el autorizador; la web lo trata igual) |
| `CUENTA_SIN_REGISTRO` | 403 | Token válido sin Registro_Cuenta (fallo del disparador de post-confirmación) |
| `PROHIBIDO` | 403 | Rol incorrecto u organizador de otro club |
| `NO_ENCONTRADO` | 404 | Evento, club o reserva inexistente, o reserva de otro evento |
| `VALIDACION` | 400 | Esquema zod inválido; incluye `campos` |
| `NO_ES_ESTUDIANTE`, `SOLO_UNIVERSIDAD_ANFITRIONA`, `UNIVERSIDAD_NO_INVITADA` | 403 | Motivo_Restriccion |
| `EVENTO_INICIADO`, `YA_RESERVADO`, `CUPOS_INTERNOS_AGOTADOS`, `CUPOS_EXTERNOS_AGOTADOS` | 409 | Motivo_Restriccion |
| `CONFLICTO_TEMPORAL` | 503 | Conflictos de transacción agotados |
| `ERROR_INTERNO` | 500 | Cualquier excepción no prevista; sin traza en la respuesta |

- Errores de Cognito en la web: `UserLambdaValidationException` con `DOMINIO_NO_PERMITIDO` → error en el campo correo con la lista de dominios. `TOPE_REGISTROS` → aviso de cupo de demo agotado. `UsernameExistsException` → "Este correo ya tiene una cuenta". `NotAuthorizedException` → mensaje genérico de credenciales.
- Logs: JSON con `idSolicitud`, ruta, estado, duración y `codigo`. Nunca incluyen tokens, contraseñas, correos ni nombres. El `sub` se registra como hash SHA-256 truncado.
- Web: cada pantalla con datos tiene los estados de carga (esqueleto), vacío (texto + acción) y error (mensaje + "Reintentar") (Req. 14.3–14.5). Los errores por campo se muestran junto al campo y se enlazan con `aria-describedby`.

## Testing Strategy

| Capa | Herramienta | Qué cubre |
|---|---|---|
| Propiedades del core | Vitest + fast-check, mínimo 100 iteraciones por propiedad | Propiedades 1–17 |
| Unitarias y ejemplos | Vitest | Mapeo motivo→HTTP, dataset del seed, disparadores (pre/post), guardia de la Identidad_Local, formato de error 500, iniciales, tope de registros en el límite |
| API con repositorio en memoria | Vitest + `app.request()` de Hono | Autorización por rol y club, 401/403/404, campos inyectados ignorados, proyección mínima |
| Integración con DynamoDB Local | Vitest + Docker `amazon/dynamodb-local` | Transacción de reserva, concurrencia (N = 10 y K ∈ {1, 3} sobre el último cupo; 5 solicitudes del mismo estudiante), marcas de asistencia simultáneas, reset |
| Extremo a extremo por HTTP | Vitest contra el servidor local con Identidad_Local | Flujo obligatorio del Req. 18.10 |
| Infraestructura | `aws-cdk-lib/assertions` | Autorizador JWT, bajo demanda, retención 14 días, IAM por función, CORS, cliente sin secreto, revocación, cabeceras de Amplify, presupuesto, alarmas, etiquetas |
| Build | `scripts/check-bundle.ts` | JS inicial ≤ 200 KB gzip |
| Manual (lista en el README) | Navegador a 360 px, teclado, DevTools Lighthouse, `impeccable audit` | Req. 14, 15, 21.2 |
| Prueba_Humo | `scripts/smoke.ts` contra AWS | Req. 21.4–21.6 y medición p95 (21.1) |

- `npm test` ejecuta todo lo que no requiere AWS. Si DynamoDB Local no responde, las pruebas de integración fallan con un mensaje que indica `npm run local:db`.
- Cada prueba lleva el ID del criterio en su nombre (`R9.2 …`), y cada prueba de propiedad la etiqueta `Feature: pasate-mvp, Property N: …`.
- Las propiedades sobre reservas usan el repositorio en memoria, que es atómico por ser síncrono dentro de un solo hilo. La atomicidad real de DynamoDB se verifica en la capa de integración, porque la concurrencia es costosa de iterar 100 veces.
- Los criterios de UI, IaC y documentación no usan PBT: se cubren con ejemplos, aserciones CDK y la lista manual.

## Correctness Properties

*Una propiedad es una característica o comportamiento que debe cumplirse en todas las ejecuciones válidas de un sistema: una afirmación formal de lo que el sistema debe hacer. Las propiedades conectan la especificación legible por personas con garantías verificables por máquina.*

### Property 1: Los valores enviados por el cliente no cambian las decisiones

*Para toda* solicitud a la API (reservar, publicar, editar perfil o editar club) y todo conjunto de claves inyectadas `universidad`, `rol`, `clubId`, `sub`, `correo`, `nombre`/`tipo` del club, con valores arbitrarios en el cuerpo, la consulta o las cabeceras, el estado HTTP, el `codigo` y los datos persistidos son idénticos a los de la misma solicitud sin esas claves.

**Validates: Requirements 1.6, 3.6, 5.9, 6.1**

### Property 2: El dominio del correo determina la Universidad y el registro siempre es Estudiante

*Para todo* correo, `universidadDeCorreo` devuelve la Universidad asociada si el dominio (sin distinguir mayúsculas) está en los Dominios_Permitidos, y `null` en caso contrario. *Para todo* correo con dominio permitido, `registroDesdeAutoRegistro` produce un Registro_Cuenta con esa Universidad y Rol `ESTUDIANTE`. El disparador de pre-registro y la Identidad_Local rechazan exactamente los correos para los que `universidadDeCorreo` devuelve `null`.

**Validates: Requirements 2.2, 2.5, 2.11, 17.3**

### Property 3: Las validaciones aceptan lo válido y señalan el campo inválido

*Para todo* evento, registro, perfil de estudiante o perfil de club generado como válido, el esquema correspondiente lo acepta. *Para toda* mutación de exactamente un campo a un valor fuera de su rango o formato, el esquema lo rechaza y `aErroresDeCampo` incluye ese campo. A través de la API, la respuesta es 400 con `codigo = VALIDACION`, el campo en `campos` y ningún dato creado.

**Validates: Requirements 2.8, 3.7, 5.8, 6.3, 6.4, 6.5, 6.6, 6.7, 6.9, 6.10, 6.11, 6.12, 6.13, 6.14, 6.15, 6.16, 6.17, 20.2**

### Property 4: Ida y vuelta de fecha y hora en Guayaquil

*Para toda* fecha `YYYY-MM-DD` válida y hora `HH:mm`, `partesLocales(instanteDesdeLocal(fecha, hora))` devuelve la misma fecha y hora. *Para todo* instante, `instanteDesdeLocal(partesLocales(instante))` es igual al instante truncado al minuto.

**Validates: Requirements 6.8, 15.4**

### Property 5: El catálogo contiene exactamente los eventos vigentes, filtrados y ordenados

*Para todo* conjunto de eventos, instante `ahora` y filtro opcional de Universidad, `filtrarCatalogo` devuelve exactamente los eventos con `fin > ahora` y, si hay filtro, con esa Universidad_Anfitriona, ordenados por `inicio` ascendente.

**Validates: Requirements 7.2, 7.4**

### Property 6: El estado mostrado coincide con el resultado de reservar

*Para toda* cuenta, evento, estado de cupos y reservas existentes, si `evaluarElegibilidad` devuelve `NO_PUEDE_RESERVAR` con motivo M o `YA_RESERVADO`, entonces `POST /eventos/:id/reservas` responde con `codigo` M (o `YA_RESERVADO`) y no crea reservas. Si devuelve `PUEDE_RESERVAR`, la solicitud responde 201 y el contador de la bolsa sube en 1.

**Validates: Requirements 7.6, 8.12, 20.3**

### Property 7: El Enlace_Acceso solo se entrega a quien corresponde

*Para todo* evento con Enlace_Acceso y toda cuenta, la respuesta de la Ficha_Evento incluye `enlaceAcceso` si y solo si la cuenta tiene una Reserva en el evento o es Organizador del Club_Anfitrion.

**Validates: Requirements 7.10**

### Property 8: El destino de retorno siempre es una ruta interna

*Para toda* cadena `d`, `sanitizarDestino(d)` devuelve `d` si empieza con un solo `/`, no contiene `//` al inicio, ni esquema, ni `\`, ni caracteres de control; en cualquier otro caso devuelve `/`. El resultado siempre es una ruta interna.

**Validates: Requirements 7.13**

### Property 9: Clasificación interna o externa

*Para todo* par de Universidades `(u, a)`, `clasificar(u, a)` es `INTERNA` si y solo si `u = a`.

**Validates: Requirements 8.1**

### Property 10: El motivo devuelto es el primero que aplica

*Para toda* cuenta, evento, estado de cupos, indicador de reserva existente e instante, `evaluarElegibilidad` coincide con un modelo de referencia que evalúa siete predicados independientes en el orden NO_ES_ESTUDIANTE, EVENTO_INICIADO, SOLO_UNIVERSIDAD_ANFITRIONA, UNIVERSIDAD_NO_INVITADA, YA_RESERVADO, CUPOS_INTERNOS_AGOTADOS, CUPOS_EXTERNOS_AGOTADOS y devuelve el primero verdadero, o `PUEDE_RESERVAR` si ninguno lo es.

**Validates: Requirements 8.2, 8.3, 8.4, 8.5, 8.6, 8.7, 8.8, 8.9**

### Property 11: Las bolsas nunca se mezclan ni se sobrepasan, y no hay duplicados

*Para todo* evento y toda secuencia de intentos de reserva de estudiantes arbitrarios (con repeticiones) sobre el repositorio en memoria, al final: `reservasInternas` es igual al número de Reservas_Internas guardadas y es ≤ Cupo_Interno; `reservasExternas` es igual al número de Reservas_Externas guardadas y es ≤ Cupo_Externo; cada estudiante tiene como máximo una Reserva; y ninguna reserva interna incrementó el contador externo ni al revés.

**Validates: Requirements 8.13, 9.3, 9.4**

### Property 12: Mis reservas contiene solo las propias

*Para todo* conjunto de reservas de varios estudiantes en varios eventos, `GET /yo/reservas` devuelve exactamente las reservas cuyo `sub` es el de la sesión.

**Validates: Requirements 10.2**

### Property 13: El organizador solo recibe datos mínimos del estudiante

*Para todo* Registro_Cuenta de estudiante, la proyección que recibe el Organizador_Anfitrion tiene exactamente las claves `nombre`, `apellido`, `universidad` y `carrera`, con los valores del registro, y nunca `correo`, `sub`, `intereses` ni `presentacion`.

**Validates: Requirements 3.9, 11.2**

### Property 14: Marcar asistencia es idempotente

*Para toda* reserva y todo número k ≥ 1 de marcas consecutivas del Organizador_Anfitrion, el estado final de la reserva (incluido `asistenciaEn`) y los conteos del evento son iguales a los obtenidos con una sola marca.

**Validates: Requirements 11.6**

### Property 15: Los conteos del evento y del club son coherentes

*Para todo* evento y conjunto de reservas con asistencias arbitrarias, `calcularConteosEvento` cumple: `ofrecidos = cupoExterno`; `reservasExternas` es igual al número de reservas externas; `asistenciasExternas` es igual al número de reservas externas con asistencia; `asistenciasExternas ≤ reservasExternas`; la suma de `porUniversidad` es igual a los totales externos; las reservas internas solo aparecen en `internas`. *Para toda* lista de eventos de un club, `sumarConteos` es igual a la suma campo a campo de los conteos de cada evento.

**Validates: Requirements 12.4, 12.5, 12.6, 12.7, 12.8**

### Property 16: Los indicadores conservan las reservas y asistencias externas

*Para todo* conjunto de eventos y reservas, en `calcularIndicadores` la suma de Reservas_Externas recibidas por todas las Universidades anfitrionas es igual a la suma de Reservas_Externas hechas por los estudiantes de todas las Universidades, y lo mismo para Asistencias_Externas. Ninguna universidad aparece como visitante de sus propios eventos.

**Validates: Requirements 13.4**

### Property 17: Todo error tiene la forma de Respuesta_Error

*Para todo* error lanzado durante una solicitud (ErrorPasate con cualquier código, ZodError o excepción arbitraria), `aRespuestaError` produce un estado entre 400 y 599 y un cuerpo con `codigo` no vacío en mayúsculas, `mensaje` no vacío e `idSolicitud` igual al de la solicitud. Para excepciones que no son ErrorPasate ni ZodError, el estado es 500, el `codigo` es `ERROR_INTERNO` y el cuerpo no contiene el mensaje ni la traza originales.

**Validates: Requirements 20.1, 20.4**

## Operación, costo y forma de trabajo

### Despliegue (requiere aprobación explícita)

1. `npx cdk bootstrap` (una vez por cuenta y región) → `npx cdk synth --strict` → `npx cdk diff`.
2. Revisión de costo con `aws-billing-and-cost-management` y confirmación del usuario.
3. `npx cdk deploy -c alertEmail=… -c presupuestoUsd=5`.
4. `npm run seed:aws` con `PASATE_DEMO_PASSWORD` en el entorno.
5. `npm run deploy:web` → `npm run smoke`.
6. Eliminación: `npm run destroy` (`cdk destroy`).

### Costo esperado

Con el volumen de la demo (cientos de usuarios y miles de solicitudes), Cognito Lite, Lambda, CloudWatch (10 alarmas), SNS por correo y un presupuesto quedan dentro de los niveles gratuitos permanentes. DynamoDB bajo demanda, HTTP API (gratis solo los primeros 12 meses de la cuenta) y Amplify Hosting (almacenamiento y transferencia) cobran por uso, del orden de centavos de dólar al mes. El presupuesto de 5 USD con alerta al 80 % es la salvaguarda.

Por eso el Req. 16.17 fija un costo mensual estimado menor a 1 USD, que se verifica en la tarea de despliegue antes de ejecutar `cdk deploy`.

### Forma de trabajo Kiro ↔ Codex

- Kiro implementa una subtarea, ejecuta las pruebas y hace un commit con Conventional Commits que referencia la tarea (por ejemplo, `feat(core): elegibilidad y precedencia de motivos [2.1]`).
- Codex CLI revisa ese commit en modo lectura y escribe sus hallazgos solo en `docs/reviews/<tarea>.md`. Kiro aplica los cambios en un commit aparte. Nunca editan el mismo archivo al mismo tiempo.
- `AGENTS.md` (Codex) y `.kiro/steering/pasate.md` (Kiro) contienen el stack, los comandos, las convenciones, las reglas de seguridad y este protocolo.
- El repositorio git se inicializa dentro de la carpeta del proyecto, con `.gitignore` para `node_modules`, `cdk.out`, `.env*` (excepto `.env.example`) y `dist`. Se recomienda mover el proyecto fuera de OneDrive antes de `npm install`.

### Riesgos

| Riesgo | Mitigación |
|---|---|
| Plazo (martes 23:59) con 21 requisitos | Tareas ordenadas por prioridad; los requisitos Deseables van al final y pueden recortarse |
| La Identidad_Local difiere de Cognito | Las mismas funciones del core en ambos; Prueba_Humo tras desplegar |
| Fallo del disparador de post-confirmación | `CUENTA_SIN_REGISTRO` explícito y alarma de errores de Lambda |
| Docker no disponible al probar | Mensaje claro; las pruebas de core y API en memoria corren sin Docker |
| OneDrive bloquea `node_modules` | Mover el proyecto o excluir la carpeta de la sincronización |
| Despliegue público con dominios demo | Tope de registros, reset y etiqueta Demo visible |

## Trazabilidad

| Requisito | Componentes |
|---|---|
| 1 | Cognito + cliente, autorizador JWT, `identidad/*`, `auth/` web, `RutaProtegida`, `BarraNav` |
| 2 | Disparadores pre/post, `dominios.ts`, `EsquemaRegistro`, pantalla de registro |
| 3 | `GET/PUT /yo`, `EsquemaPerfilEstudiante`, `proyectarEstudianteParaOrganizador`, `/perfil` |
| 4 | `datos-demo.ts`, `seed.ts`, `reset.ts`, `Insignia` Demo |
| 5 | `/clubes*`, `PUT /club/perfil`, `EsquemaPerfilClub`, `iniciales.ts` |
| 6 | `POST /eventos`, `EsquemaEventoNuevo`, `tiempo.ts`, `/org/eventos/nuevo` |
| 7 | `GET /eventos*`, `catalogo.ts`, `visibilidad.ts`, `destino.ts`, `/catalogo`, `/eventos/:id` |
| 8, 9 | `elegibilidad.ts`, `capacidad.ts`, `Repositorio.reservar` (transacción) |
| 10 | `GET /yo/reservas`, `/mis-reservas`, confirmación en la ficha |
| 11 | `/club/eventos*`, `marcarAsistencia`, `/org/eventos/:id` |
| 12 | `conteos.ts`, panel del evento y resumen del club |
| 13 | `GET /indicadores`, `calcularIndicadores`, `/indicadores` |
| 14, 15 | `tokens.css`, componentes base, proceso `impeccable` |
| 16 | `infra/PasateStack` |
| 17 | `local.ts`, `identidad/local.ts`, `docker-compose.yml`, `.env.example` |
| 18 | Estrategia de pruebas |
| 19 | README |
| 20 | `errores.ts`, middleware de errores, `api/cliente.ts` |
| 21 | `smoke.ts`, `check-bundle.ts`, revisión Lighthouse |
