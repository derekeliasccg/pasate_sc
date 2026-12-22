# Slides — Pásate · Semana CIAP

Diapositivas para la presentación del proyecto.

## Arrancar

```powershell
cd slides
npm install
npm run dev      # abre http://localhost:3030
```

> Necesitas Node.js 22+ y conexión a internet para descargar Slidev la primera vez.
> Las fuentes Poppins se cargan de Google Fonts en el modo dev de las slides
> (es distinto a la web, que las sirve autohospedadas desde Amplify Hosting).

## Exportar a PDF

```powershell
npm run export   # genera pasate-semana-ciap.pdf
```

Requiere `playwright-chromium`; si falta, Slidev lo pedirá.

## Estructura

- `slides.md` — el deck completo (9 slides + portada y cierre)
- El deck usa imágenes de `../docs/capturas/` y del logo `../branding/logo/`

## Slides

| # | Título |
|---|---|
| 1 | Portada |
| 2 | El problema |
| 3 | Cómo funciona (con captura del catálogo) |
| 4 | Reglas de cupos y precedencia de motivos |
| 5 | Reserva atómica |
| 6 | ODS 4 — tres cifras separadas |
| 7 | Arquitectura en AWS |
| 8 | Calidad: 783 pruebas |
| 9 | La interfaz (capturas a 360 px) |
| 10 | Límites y próximos pasos |
| 11 | Cierre con métricas y URL |

## Notas

- Slidev 53.5.2 tiene avisos de auditoría en dependencias internas (pptxgenjs, dompurify, image-size). Son de uso interno en las herramientas de exportación; las slides no se publican en la web y el riesgo en este contexto es mínimo. No toques `--force` en `npm audit fix` ya que haría un downgrade que podría romper la compatibilidad con Node.js 24.
- Las fuentes Poppins se cargan de Google Fonts en el modo dev de Slidev (es distinto a la web de Pásate, que las sirve autohospedadas).
