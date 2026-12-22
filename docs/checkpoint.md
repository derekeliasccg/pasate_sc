# Checkpoint del proyecto (22 de diciembre de 2026)

Documento para retomar el trabajo en otra sesión. No contiene secretos ni datos de la cuenta de AWS.

## Estado

- **Fases 1 a 5 terminadas** y revisadas con Codex: flujo obligatorio completo en local, reglas y reserva atómica, asistencia y conteos, suite de pruebas, infraestructura en CDK y despliegue en AWS con prueba de humo (p95 de 206 ms).
- **Fase 6 en curso.** Hecho: 11.1 registro de estudiantes (`0bfe629`) y 11.2 Mi perfil (`5dbc44e`).
- **Alcance elegido para esta entrega (plan A):** terminar el diseño visual (12.1 a 12.3), el README (13.1) y volver a desplegar la web (13.2). Quedan fuera 11.3 (perfiles de club), 11.4 y 11.5 (indicadores ODS 4).
- **Código de 11.5 guardado aparte:** `git stash list` muestra `stash@{0}: respaldo-11.2-11.5-parcial`. No hacer `drop`. Incluye el permiso `dynamodb:Scan` de la infraestructura, que no está desplegado.
- **Marca:** el logo y un GIF de 10 s están en `branding/`. La paleta aproximada es marino `#111827`, coral `#FF6B55` y crema `#F8F8F3`, con tipografía tipo Poppins. El GIF queda para las diapositivas de Slidev (opcional, para después).

## Decisión de alcance de la web (tarea 12.2)
- Clubes, Indicadores y Mi club quedan fuera de esta entrega (11.3 a 11.5). No hay pantallas "Próximamente": se quitaron del menú y las rutas `/clubes`, `/indicadores` y `/org/club` caen en "Página no encontrada".
- Menú del estudiante: Catálogo, Mis reservas y Mi perfil. Menú del organizador: Mis eventos, Publicar evento, Catálogo y Mi perfil.
- En Mi perfil, el club del organizador es texto de solo lectura; en la ficha del evento el nombre del club no es enlace.
- La nota está en `design.md` (sección `@pasate/web`); `requirements.md` no se modifica.
## Pendiente, en este orden (una tarea a la vez, sin paralelo)

1. **12.1** Sistema_Visual a partir del logo: tokens, componentes base, Poppins autohospedada, logo en SVG y favicon. **Hay trabajo parcial sin verificar y sin commit de intentos cancelados**: `packages/web/PRODUCT.md`, `public/`, `src/assets/`, `src/estilos/`, `src/ui/`, y cambios en `index.html`, `package.json` (web), `package-lock.json`, `main.tsx`, `Rutas.tsx`, `Ingresar.tsx` y `estilos.css`. Antes de seguir: revisar con `git status` y `git diff`, correr `npm test` y `npm run typecheck`, y reutilizar lo que sirva o descartarlo. Nada de eso está en GitHub.
2. **12.2** Aplicar el sistema visual a todas las pantallas, con barra inferior por rol, estados de carga, vacío y error.
3. **12.3** Auditoría a 360 px, teclado y contraste, `scripts/check-bundle.ts` (JS ≤ 200 KB gzip) y Lighthouse móvil.
4. **13.1** README (comandos, cuentas demo, arquitectura, guion de demo de 5 minutos, límites, pruebas).
5. **13.2** Volver a desplegar: la web (`npm run deploy:web`) y la API (`npm run deploy`, por `PUT /yo/perfil`). Ambos pasos necesitan aprobación explícita.
6. **14** Checkpoint final.

## Pendientes fuera del plan

- Codex aún no revisó `fa27c68`, `3753952`, `0bfe629` y `5dbc44e`.
- Confirmar la suscripción de alertas de SNS desde el correo de AWS.
- La web desplegada es anterior al registro y a Mi perfil; hasta el próximo despliegue no los muestra.
- Dos pruebas web (p. ej. `PanelOrganizador.test.tsx`) fallan a veces bajo carga y pasan al repetirlas.
- Opcional: la dirección de Amplify no puede ser `pasate.amplifyapp.com`. Se puede renombrar la rama (`pasate.<id>.amplifyapp.com`) o usar un dominio propio.

## Reglas para retomar

- Una tarea a la vez; verificar `git status` antes de lanzar un subagente.
- Marcar una tarea como completada solo después de ver su commit.
- No usar `aws`, `cdk deploy`, `deploy:web`, `seed:aws`, `reset:aws` ni `destroy` sin aprobación.
- No leer ni subir `.env`.
