# Product

<!-- impeccable:product-schema 1 -->

> Capturado sin entrevista (ejecución sin interlocutor): los hechos salen de `.kiro/specs/pasate-mvp/requirements.md`, `AGENTS.md` y del encargo de la tarea 12.1. Lo que no está confirmado por esas fuentes lleva la marca *(inferido)*.

## Platform

web

## Users
- **Estudiantes de ESPOL, UG y UCSG** durante Semana CIAP. Entran casi siempre desde el celular, entre clases, a descubrir talleres de otras universidades, ver si pueden reservar (y por qué no, si no pueden) y reservar un cupo. *(inferido: uso móvil, sesiones cortas)*
- **Organizadores de clubes** que publican eventos, ofrecen Cupos_Externos, marcan asistencia en el lugar del evento y leen conteos de cupos externos ofrecidos, reservas y asistencias.

## Product Purpose
Abrir los talleres de cada universidad a estudiantes de las otras dos (ODS 4, educación de calidad). Éxito: un estudiante entiende en segundos qué puede reservar y por qué, y un club ve conteos separados y honestos de cupos externos ofrecidos, reservas y asistencias.

## Positioning
Una agenda de talleres entre universidades que explica cada restricción (Motivo_Restriccion) en lugar de ocultar o desactivar sin decir por qué, y que mide el acceso externo por separado de la asistencia interna.

## Operating Context
Web responsive (móvil primero) en Amplify Hosting. Datos de demostración, correos en dominios `*.demo.test`. Contenido en español. Los organizadores usan el panel en el evento, con luz variable y una mano libre.

## Capabilities and Constraints
- Catálogo, ficha de evento, Mis reservas, Mi perfil, Clubes, Indicadores, publicar evento, reservas de un evento con marcar asistencia, panel de conteos.
- Navegación por Rol: estudiante con 5 pestañas; organizador con 4 más "Más".
- CSP solo `'self'`: sin fuentes ni scripts de CDN, sin estilos en línea en el HTML. JS inicial ≤ 200 KB gzip.
- Accesibilidad: objetivos táctiles ≥ 44 px, contraste ≥ 4.5:1 en texto, el estado nunca se comunica solo con color.
- Universidad, Rol y Club vienen siempre del servidor, nunca del cliente.
- Sin librerías de UI.

## Brand Commitments
- Nombre: **Pásate** (la "á" con tilde coral). Leyenda "(demo)" mientras sea demostración.
- Símbolo: una "P" de línea geométrica cruzada por una onda coral. Originales en `branding/logo/` y animación en `branding/animacion/`.
- Colores medidos del logo: azul marino `#141A2A`, coral `#FC6651`, crema `#F7F7F1`. Sobre fondo oscuro el símbolo va en crema.
- Tipografía de marca: sans geométrica gruesa (Poppins).
- Los colores de ESPOL, UG y UCSG en la interfaz son colores de la plataforma, no los institucionales, y siempre acompañan al nombre en texto.

## Evidence on Hand
`branding/logo/*.jpeg` (símbolo, símbolo con nombre, versión sobre fondo oscuro, logos completos) y `branding/animacion/*.gif`. No hay testimonios, métricas reales ni fotos de eventos; no inventarlos.

## Product Principles
1. Decir siempre el porqué: cada estado de elegibilidad lleva su motivo en texto.
2. El móvil manda: todo se usa con una mano y a 360 px.
3. Los conteos externos e internos nunca se mezclan.
4. Familiaridad antes que ocurrencia: controles estándar, la marca aparece en tipografía, color y un gesto.
5. Honestidad de demo: lo que es de demostración se rotula.

## Accessibility & Inclusion
WCAG 2.2 AA como piso: contraste, foco visible, etiquetas asociadas, `aria-describedby` en errores, `prefers-reduced-motion` respetado, estado nunca solo por color.
