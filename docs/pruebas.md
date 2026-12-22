# Pruebas de Pásate

Insumo para la sección de pruebas del README (Req. 19.8).

## Comandos

| Comando | Qué ejecuta | Necesita |
|---|---|---|
| `npm test` | Todos los proyectos de Vitest | `npm run local:db` (DynamoDB Local en Docker) |
| `npm run test:unit` | Solo `core`, `api`, `web`, `infra` y `scripts` (sin integración) | Nada más que `npm install` |
| `npm run build:web` y luego `npm run check:bundle` | Construye la web y suma el JavaScript inicial de `packages/web/dist` (el `<script type="module">` y los `modulepreload` de `index.html`) comprimido con gzip. Imprime el desglose por archivo y sale con código 1 si supera 200 KB (Req. 21.3). `--dist <carpeta>` mide otra carpeta | Haber construido la web; no usa red |

Ninguna prueba usa AWS ni otra red externa (Req. 18.1). Los clientes de DynamoDB de las pruebas solo aceptan endpoints de localhost (`DYNAMO_ENDPOINT`, por defecto `http://localhost:8000`) y usan credenciales ficticias. Si DynamoDB Local no responde, el `globalSetup` de los proyectos de integración (`packages/api/test/apoyo/dynamoLocal.global.ts`) detiene `npm test` antes de cargar las pruebas con este mensaje:

```
DynamoDB Local no responde en http://localhost:8000 (connect ECONNREFUSED …). Arráncalo con `npm run local:db` y vuelve a ejecutar `npm test`.
```

Cada prueba de integración crea una tabla de nombre único y la borra al terminar. Las contraseñas de prueba se generan al vuelo; ninguna prueba lee el `.env`.

## Qué cubre cada grupo

| Proyecto de Vitest | Archivos | Qué cubre | Requisitos principales |
|---|---|---|---|
| `core` | `packages/core/src/*.test.ts` | Modulo_Reglas puro: validación de eventos, elegibilidad y precedencia de motivos, cupos por bolsa, conteos ODS 4, visibilidad del Enlace_Acceso, catálogo, destino de retorno, tiempo UTC-5 y Respuesta_Error. Propiedades 10 y 15 | 6, 7.2, 7.4, 7.10, 7.13, 8, 12, 15.4, 20 |
| `api` | `packages/api/src/**/*.test.ts`, `packages/api/test/**/*.test.ts` (sin `*.integracion`) | App Hono con la Identidad_Local y el repositorio en memoria: 401 en cada ruta protegida (la lista se deriva de las rutas registradas), roles y 403, campos del cliente ignorados, reservas y cada Motivo_Restriccion, reintentos de la transacción, asistencia idempotente, panel del organizador, CORS, 500 sin traza, `idSolicitud` en respuesta y logs, logs sin datos personales, guardia de la Identidad_Local, endpoint local de las pruebas. Propiedades 1, 6, 11 y 14 | 1, 3.9, 6.1, 6.2, 7, 8, 9.1, 9.5, 10, 11, 12.8, 16.10, 17.6, 18.2, 18.4–18.7, 20 |
| `api-integracion` | `packages/api/test/*.integracion.test.ts` | `RepositorioDynamo` contra DynamoDB Local; N reservas simultáneas por K cupos de cada bolsa, el mismo estudiante en paralelo y marcas de asistencia simultáneas por HTTP | 9.1–9.5, 10, 11.5–11.8, 18.3 |
| `web` | `packages/web/src/**/*.test.{ts,tsx}` | Interfaz según el Rol de la API, aviso de acceso no permitido, catálogo y ficha con Estado_Elegibilidad, reserva y confirmación, Mis_Reservas, panel del organizador con conteos separados, cliente HTTP y sesión local | 1.3, 1.7–1.12, 6.18, 7, 10, 11, 12, 14, 15.1 |
| `infra` | `infra/test/*.test.ts` | Aserciones de AWS CDK (se agregan en la tarea 9.5; hoy no hay archivos) | 16, 18.9 |
| `scripts` | `scripts/datos-demo.test.ts`, `scripts/lib/*.test.ts` (incluye `bundle.test.ts`: lectura de `index.html` y suma gzip), `scripts/test/apoyo/*.test.ts` | Contenido del dataset demo (universidades, clubes, tipos, cuentas, dominios demo, eventos requeridos), argumentos de seed y reset, y la espera acotada de las lecturas de GSI2 que usan las pruebas de extremo a extremo | 4.1–4.11, 18.10 |
| `scripts` (AWS, sin red) | `scripts/lib/{aws,seed-aws,srp,web-aws,humo}.test.ts` | Guardas de los scripts de AWS (`--destino aws`, región, STS simulado, mensaje de `aws login`), salidas de `infra/cdk-outputs.json`, `mapearSubs`, llamadas a Cognito simulado (`SUPPRESS`, contraseña permanente), SRP idéntico al de Amplify v6, zip de la web y secuencia de Amplify, pasos y código de salida de la Prueba_Humo | 4.4, 4.11, 16.2, 21.1, 21.4–21.6 |
| `scripts-integracion` | `scripts/test/*.integracion.test.ts` | Seed y reset contra DynamoDB Local; seed y reset de AWS con Cognito simulado sobre DynamoDB Local; Prueba_Humo completa contra la app real con Cognito simulado; recorrido HTTP contra el servidor local; extremo a extremo del flujo obligatorio (publicar, rechazo UG en Solo_Propia de ESPOL, reserva con UG invitada, asistencia y conteos) | 4.1, 4.4, 4.11, 18.5, 18.10, 21.4–21.6 |

## Auditoría de interfaz (tarea 12.3)
No es parte de `npm test`: se hace a mano con Chrome sobre el entorno local (`npm run dev`, o `vite preview` de un build en modo local) y no deja dependencias en el repositorio.

- **Recorrido a 360, 390 y 768 px, por Rol:** ingreso, registro, catálogo con y sin filtro, ficha (reservable, no reservable, ya reservado), Mis reservas, Mi perfil, Mis eventos, publicar evento con las tres políticas, reservas de un evento con asistencia y las pantallas de acceso no permitido y de ruta inexistente.
- **En cada pantalla:** sin desplazamiento horizontal (`scrollWidth <= innerWidth`), objetivos táctiles de al menos 44 × 44 px, axe-core con las etiquetas WCAG 2.2 AA y buenas prácticas (incluido el contraste real), recorrido con Tab (anillo de foco de al menos 2 px, orden lógico, sin trampas y sin quedar tapado por la barra inferior fija) y capturas a 360 px.
- **Pares de tokens:** `packages/web/src/estilos/tokens.test.ts` comprueba los 31 pares de texto y fondo (mínimo 5,03:1 en texto; los bordes de control, 3:1 como mínimo).
- **Lighthouse móvil sobre el catálogo (Req. 21.2):** `npx lighthouse` contra el build de producción en modo local con la sesión iniciada. Medición en AWS (tarea 13.2, 2026-12-22): `/ingresar` y `/catalogo` obtienen rendimiento 100, accesibilidad 100, buenas prácticas 96 y SEO 100 (3 corridas cada una); ver [`despliegue.md`](despliegue.md).
- **Capturas versionadas:** `docs/capturas/*.webp` (360 px) para el README.