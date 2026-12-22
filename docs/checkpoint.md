# Checkpoint del proyecto (22 de diciembre de 2026)

Documento para retomar el trabajo en otra sesión. No contiene secretos ni datos de la cuenta de AWS.

## Estado

- **Fases 1 a 5 terminadas** y revisadas con Codex: flujo obligatorio completo en local, reglas y reserva atómica, asistencia y conteos, suite de pruebas, infraestructura en CDK y despliegue en AWS con prueba de humo (p95 de 206 ms).
- **Fase 6 en curso.** Hecho: 11.1 registro de estudiantes (`0bfe629`), 11.2 Mi perfil (`5dbc44e`), 12 terminada (12.1 Sistema_Visual `730315b`, 12.2 pantallas con el nuevo diseño y 12.3 auditoría a 360 px con `check:bundle`: 125 KB gzip) y 13.1 README de entrega.
- **Alcance elegido para esta entrega (plan A):** diseño visual (12), README (13.1) y volver a desplegar la web (13.2). Quedan fuera 11.3 (perfiles de club), 11.4 y 11.5 (indicadores ODS 4).
- **Código de 11.5 guardado aparte:** `git stash list` muestra `stash@{0}: respaldo-11.2-11.5-parcial`. No hacer `drop`. Incluye el permiso `dynamodb:Scan` de la infraestructura, que no está desplegado.
- **Marca:** el logo y un GIF de 10 s están en `branding/`. La paleta aproximada es marino `#111827`, coral `#FF6B55` y crema `#F8F8F3`, con tipografía tipo Poppins. El GIF queda para las diapositivas de Slidev (opcional, para después).

## Decisión de alcance de la web (tarea 12.2)
- Clubes, Indicadores y Mi club quedan fuera de esta entrega (11.3 a 11.5). No hay pantallas "Próximamente": se quitaron del menú y las rutas `/clubes`, `/indicadores` y `/org/club` caen en "Página no encontrada".
- Menú del estudiante: Catálogo, Mis reservas y Mi perfil. Menú del organizador: Mis eventos, Publicar evento, Catálogo y Mi perfil.
- En Mi perfil, el club del organizador es texto de solo lectura; en la ficha del evento el nombre del club no es enlace.
- La nota está en `design.md` (sección `@pasate/web`); `requirements.md` no se modifica.

## Pendiente, en este orden (una tarea a la vez, sin paralelo)

1. **13.2** Hecho: la API (`npm run deploy`) y la web (`npm run deploy:web`) se volvieron a desplegar, la prueba de humo dio p95 de 222 ms y Lighthouse móvil en AWS dio rendimiento 100 (Req. 21.2). Detalle en [`despliegue.md`](despliegue.md).
2. **14** Checkpoint final.

## Pendientes fuera del plan

- Codex aún no revisó `fa27c68`, `3753952`, `0bfe629`, `5dbc44e`, `730315b` y los tres commits de 12.2.
- Confirmar la suscripción de alertas de SNS desde el correo de AWS.
- La web desplegada es anterior al registro y a Mi perfil; hasta el próximo despliegue no los muestra.
- Dos pruebas web (p. ej. `PanelOrganizador.test.tsx`) fallan a veces bajo carga y pasan al repetirlas.
- Opcional: la dirección de Amplify no puede ser `pasate.amplifyapp.com`. Se puede renombrar la rama (`pasate.<id>.amplifyapp.com`) o usar un dominio propio.

## Reglas para retomar

- Una tarea a la vez; verificar `git status` antes de lanzar un subagente.
- Marcar una tarea como completada solo después de ver su commit.
- No usar `aws`, `cdk deploy`, `deploy:web`, `seed:aws`, `reset:aws` ni `destroy` sin aprobación.
- No leer ni subir `.env`.
