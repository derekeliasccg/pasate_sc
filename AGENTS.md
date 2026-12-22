# AGENTS.md: reglas para Codex CLI en Pásate

Pásate es una web responsive para Semana CIAP. Estudiantes de ESPOL, UG y UCSG descubren talleres de otras universidades, ven si pueden reservar y por qué, y reservan un cupo. Los clubes publican eventos, marcan asistencia y ven conteos separados de cupos externos ofrecidos, reservas y asistencias (ODS 4).

La especificación está en `.kiro/specs/pasate-mvp/` (`requirements.md`, `design.md`, `tasks.md`). Ante cualquier duda, esos archivos mandan.

## Tu rol (Codex CLI)

- Trabajas **solo en modo lectura** sobre el código. Revisas el último commit de Kiro (`git show HEAD`, `git diff HEAD~1`).
- Escribes tus hallazgos **solo** en `docs/reviews/<tarea>.md` (por ejemplo `docs/reviews/3.1.md`). No editas ningún otro archivo.
- No haces commits, no instalas dependencias y no ejecutas comandos que creen o cambien recursos en AWS.

## Stack

| Parte | Tecnología |
|---|---|
| Monorepo | npm workspaces, TypeScript estricto, ESM (`"type": "module"`) |
| `packages/core` (`@pasate/core`) | Modulo_Reglas puro, sin E/S: validación con zod, elegibilidad, cupos, conteos, tiempo (UTC-5 fijo) |
| `packages/api` (`@pasate/api`) | Hono; corre en AWS Lambda (API Gateway HTTP API) y en un servidor Node local; DynamoDB con AWS SDK v3 |
| `packages/web` (`@pasate/web`) | React + Vite + React Router, SPA estática en Amplify Hosting |
| `infra` (`@pasate/infra`) | AWS CDK en TypeScript (`PasateStack`), región us-east-1 |
| `scripts` (`@pasate/scripts`) | seed, reset, dev, deploy-web, smoke, check-bundle (con `tsx`) |
| Pruebas | Vitest + fast-check + `aws-cdk-lib/assertions` + DynamoDB Local (Docker) |

## Comandos

| Comando | Qué hace |
|---|---|
| `npm install` | Instala todos los workspaces |
| `npm test` | Ejecuta todas las pruebas (sin AWS); las de integración necesitan `npm run local:db` |
| `npm run test:unit` | Ejecuta solo las pruebas sin Docker (core, api en memoria, web, infra, scripts) |
| `npm run typecheck` | Verifica tipos en los workspaces |
| `npm run local:db` | Arranca DynamoDB Local en `localhost:8000` (Docker) |
| `npm run seed:local` / `npm run reset:local` | Carga o restablece los datos demo en local |
| `npm run dev` | Arranca la API local (`:3001`) y Vite (`:5173`) |

Comandos de AWS (solo con aprobación explícita del usuario; Codex nunca los ejecuta): `npm run deploy` (`cdk deploy` con `-c alertEmail=$PASATE_ALERT_EMAIL`, escribe `infra/cdk-outputs.json`), `npm run seed:aws`, `npm run reset:aws`, `npm run deploy:web`, `npm run smoke` y `npm run destroy`. Leen las salidas de `infra/cdk-outputs.json` (ignorado por git) y, del `.env` raíz opcional, `PASATE_DEMO_PASSWORD` y `PASATE_ALERT_EMAIL` (correo de las alarmas y del presupuesto). Las credenciales salen de la cadena por defecto del SDK (`aws login` o SSO), nunca del repositorio.

## Convenciones

- Código, identificadores de dominio y mensajes en español, con los términos del glosario de `requirements.md` (Registro_Cuenta, Motivo_Restriccion, Cupo_Externo…).
- Las funciones de `@pasate/core` son puras y reciben `ahora: Date` como parámetro; nunca leen el reloj del sistema.
- La web y la API usan los mismos esquemas zod de `@pasate/core`.
- Toda respuesta de error de la API es una Respuesta_Error: `{ codigo, mensaje, idSolicitud, campos? }`.
- Cada prueba lleva en su nombre el ID del criterio: `R8.7 …`.
- Cada prueba de propiedad usa fast-check con al menos 100 iteraciones y la etiqueta `Feature: pasate-mvp, Property N: …`.
- Commits con Conventional Commits que citan la tarea: `feat(core): precedencia de motivos [3.1]`.

## Reglas de seguridad

- Sin secretos, contraseñas, claves ni datos personales reales en el repositorio. Solo `.env.example` con marcadores.
- Todos los datos son de demostración, con correos en dominios demo (`@espol.demo.test`, `@ug.demo.test`, `@ucsg.demo.test`).
- Universidad, Rol y Club se derivan **solo** del Registro_Cuenta en el servidor, a partir del `sub` del Token_Acceso. Ninguna ruta los lee del cuerpo, la consulta ni las cabeceras.
- Los logs no incluyen tokens, contraseñas, correos ni nombres de personas.
- La Identidad_Local solo arranca con `PASATE_ENTORNO=local` y nunca en Lambda.
- **Ningún despliegue ni cambio de recursos en AWS sin aprobación explícita del usuario** (`cdk bootstrap`, `cdk deploy`, `cdk destroy`, seed o reset contra AWS).

## Protocolo Kiro ↔ Codex

1. Kiro implementa una subtarea de `tasks.md`, ejecuta las pruebas y hace un commit con Conventional Commits que cita la tarea.
2. Codex revisa ese commit en modo lectura y escribe sus hallazgos en `docs/reviews/<tarea>.md`: severidad (alta, media, baja), archivo y línea, problema y corrección sugerida. Revisa sobre todo reglas de dominio frente a `requirements.md`, pruebas, seguridad y permisos.
3. Kiro aplica las correcciones en un commit aparte (`fix(<ámbito>): revisión de Codex [<tarea>]`) antes de pasar a la siguiente subtarea.
4. Nunca editan el mismo archivo al mismo tiempo: Codex solo escribe en `docs/reviews/`, y Kiro no edita una revisión mientras Codex la escribe.
