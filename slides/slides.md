---
theme: default
title: Pásate — Semana CIAP
titleTemplate: "%s"
info: |
  Pásate conecta estudiantes de ESPOL, UG y UCSG con talleres de otras universidades.
  Proyecto para Semana CIAP — diciembre 2026.
highlighter: shiki
lineNumbers: false
drawings:
  persist: false
transition: slide-left
mdc: true
colorSchema: light
fonts:
  sans: "Poppins"
  weights: "400,600,700"
css: unocss
---

<style>
  :root {
    --color-marino: #141A2A;
    --color-coral: #FC6651;
    --color-crema: #F7F7F1;
    --color-espol: #13919B;
    --color-ug: #7B5CD6;
    --color-ucsg: #D9971E;
  }

  .slidev-layout {
    background: var(--color-crema);
    color: var(--color-marino);
  }

  .cover-bg {
    background: var(--color-marino);
  }

  h1, h2, h3 {
    color: var(--color-marino);
    font-family: 'Poppins', sans-serif;
    font-weight: 700;
  }

  .coral { color: var(--color-coral); }
  .marino { color: var(--color-marino); }

  .tag {
    display: inline-block;
    padding: 2px 10px;
    border-radius: 999px;
    font-size: 0.75rem;
    font-weight: 600;
    letter-spacing: 0.03em;
  }
  .tag-espol { background: #DDF1F2; color: #0B6670; }
  .tag-ug    { background: #EAE5F9; color: #5B3FB0; }
  .tag-ucsg  { background: #FBEBC8; color: #8A5A00; }
  .tag-coral { background: #FFE9E5; color: #B4301C; }

  .uni-dot { width: 10px; height: 10px; border-radius: 50%; display: inline-block; }
  .dot-espol { background: var(--color-espol); }
  .dot-ug    { background: var(--color-ug); }
  .dot-ucsg  { background: var(--color-ucsg); }

  .card {
    border: 1.5px solid #E5E5DD;
    border-radius: 12px;
    padding: 1rem;
    background: white;
  }

  .metric {
    text-align: center;
    padding: 0.75rem 1rem;
    border-radius: 10px;
    background: white;
    border: 1.5px solid #E5E5DD;
  }
  .metric .num {
    font-size: 2rem;
    font-weight: 700;
    color: var(--color-marino);
  }
  .metric .label {
    font-size: 0.72rem;
    color: #666;
    margin-top: 2px;
  }

  .reject-box {
    background: #FFF1EE;
    border: 1.5px solid #FC6651;
    border-radius: 8px;
    padding: 0.6rem 0.9rem;
    color: #B4301C;
    font-weight: 600;
    font-size: 0.85rem;
  }

  .confirm-box {
    background: #F0FAF5;
    border: 1.5px solid #22C55E;
    border-radius: 8px;
    padding: 0.6rem 0.9rem;
    color: #15803D;
    font-weight: 600;
    font-size: 0.85rem;
  }

  table th {
    background: #EEEEE8;
    font-weight: 600;
    font-size: 0.8rem;
  }
  table td, table th {
    padding: 6px 10px;
    font-size: 0.8rem;
    border: 1px solid #E5E5DD;
  }
</style>

---
layout: cover
class: cover-bg text-white
---

<div class="flex items-center gap-4 mb-8">
  <svg width="52" height="52" viewBox="0 0 100 100" fill="none" xmlns="http://www.w3.org/2000/svg">
    <rect x="12" y="10" width="12" height="80" fill="white"/>
    <rect x="12" y="10" width="52" height="12" fill="white"/>
    <path d="M24 10 Q76 10 76 46 Q76 70 48 70 L24 70" stroke="white" stroke-width="12" fill="none"/>
    <path d="M20 58 Q50 44 80 58" stroke="#FC6651" stroke-width="8" stroke-linecap="round" fill="none"/>
  </svg>
  <span class="text-4xl font-bold tracking-tight">Pásate</span>
  <span class="tag tag-coral">Demo · Semana CIAP</span>
</div>

<h1 class="text-white text-4xl leading-tight mb-4">
  Talleres entre universidades,<br>sin conocer al organizador
</h1>

<p class="text-gray-300 text-lg mb-8">
  ESPOL · Universidad de Guayaquil · UCSG
</p>

<div class="flex gap-3 mt-6">
  <a href="https://main.d17s8katu3bin1.amplifyapp.com" class="bg-white text-marino px-5 py-2 rounded-full font-semibold text-sm">
    Ver demo →
  </a>
  <a href="https://github.com/derekeliasccg/pasate_sc" class="border border-white text-white px-5 py-2 rounded-full font-semibold text-sm">
    GitHub
  </a>
</div>

<!--
30 s — presentar el proyecto en una frase.
-->

---
layout: default
---

# El problema

<div class="grid grid-cols-3 gap-4 mt-6">

<div v-click class="card">
  <div class="text-2xl mb-2">🔍</div>
  <h3 class="text-sm font-semibold mb-1">Descubrimiento cero</h3>
  <p class="text-xs text-gray-500">Un estudiante de UG no sabe que ESPOL ofrece un taller abierto a otras universidades.</p>
</div>

<div v-click class="card">
  <div class="text-2xl mb-2">❓</div>
  <h3 class="text-sm font-semibold mb-1">¿Puedo ir?</h3>
  <p class="text-xs text-gray-500">Si lo descubre por redes, no sabe si está invitado ni cuántos cupos quedan para externos.</p>
</div>

<div v-click class="card">
  <div class="text-2xl mb-2">🚪</div>
  <h3 class="text-sm font-semibold mb-1">¿Cómo entro al campus?</h3>
  <p class="text-xs text-gray-500">Sin instrucciones claras, muchos desisten antes de llegar. Hoy eso depende de conocer al organizador.</p>
</div>

</div>

<div v-click class="mt-8 card border-l-4 border-coral">
  <strong class="coral">Pásate</strong> resuelve los tres puntos en una web móvil:
  descubre, sabe si puede, reserva y encuentra cómo entrar.
</div>

<!--
45 s — el problema.
-->

---
layout: two-cols
---

# Cómo funciona

<div class="mt-4 space-y-4">

<div v-click class="card">
  <strong>Organizador</strong> publica un evento con política de inscripción:<br>
  <span class="tag tag-espol mr-1">Solo propia</span>
  <span class="tag tag-ug mr-1">Universidades invitadas</span>
  <span class="tag-coral tag">Público general</span>
</div>

<div v-click class="card">
  <strong>Estudiante</strong> ve el catálogo. Cada tarjeta le dice si puede reservar y, si no, <em>por qué</em>. La decisión la toma el servidor.
</div>

<div v-click class="card">
  Tras reservar recibe la <strong>sede, instrucciones para visitantes</strong> y el enlace de acceso (si es virtual/híbrido). No necesita conocer al organizador.
</div>

<div v-click class="card">
  El organizador <strong>marca asistencia</strong> y ve tres cifras separadas:<br>
  cupos ofrecidos · reservas · asistencias, desglosadas por universidad (ODS 4).
</div>

</div>

::right::

<div class="pl-6 pt-10">
  <img src="../docs/capturas/catalogo-360.webp" alt="Catálogo en celular" class="rounded-xl shadow-lg mx-auto" style="max-height: 420px; width: auto;">
</div>

<!--
60 s — flujo del usuario.
-->

---
layout: default
---

# Reglas de cupos: lo que el servidor decide

<div class="grid grid-cols-2 gap-6 mt-6">

<div>

**Dos bolsas separadas que nunca se mezclan**

| Bolsa | Quién puede usar |
|---|---|
| Cupo interno | Solo estudiantes de la universidad anfitriona |
| Cupo externo | Solo estudiantes de otras universidades habilitadas |

<div v-click class="mt-4 card border-l-4" style="border-color:#141A2A">
  Un estudiante interno con su bolsa llena recibe<br>
  <code>CUPOS_INTERNOS_AGOTADOS</code> aunque queden cupos externos, y viceversa.
</div>

</div>

<div>

**Orden de precedencia de motivos**

<div class="space-y-1 mt-2 text-sm">
  <div v-click class="flex items-center gap-2">
    <span class="tag tag-coral">1</span> <code>NO_ES_ESTUDIANTE</code>
  </div>
  <div v-click class="flex items-center gap-2">
    <span class="tag tag-coral">2</span> <code>EVENTO_INICIADO</code>
  </div>
  <div v-click class="flex items-center gap-2">
    <span class="tag tag-coral">3</span> <code>SOLO_UNIVERSIDAD_ANFITRIONA</code>
  </div>
  <div v-click class="flex items-center gap-2">
    <span class="tag tag-coral">4</span> <code>UNIVERSIDAD_NO_INVITADA</code>
  </div>
  <div v-click class="flex items-center gap-2">
    <span class="tag tag-coral">5</span> <code>YA_RESERVADO</code>
  </div>
  <div v-click class="flex items-center gap-2">
    <span class="tag tag-coral">6</span> <code>CUPOS_INTERNOS/EXTERNOS_AGOTADOS</code>
  </div>
</div>

<div v-click class="mt-4 card text-xs">
  Verificado con <strong>fast-check</strong> (200 iteraciones): el motivo devuelto siempre es el primero que aplica en ese orden.
</div>

</div>

</div>

<!--
45 s — las reglas de negocio.
-->

---
layout: default
---

# Reserva atómica: sin duplicados ni sobreventa

<div class="mt-4 card text-sm">

Una sola operación <code>TransactWriteItems</code> de DynamoDB ejecuta en paralelo y de forma indivisible:

```
Put reserva   → condición: attribute_not_exists(PK)
Update evento → condición: contador < capacidad AND inicio > ahora
```

</div>

<div class="grid grid-cols-3 gap-4 mt-5">

<div v-click class="card text-center">
  <div class="text-2xl mb-1">🏁</div>
  <div class="text-sm font-semibold">10 estudiantes, 1 cupo</div>
  <div class="text-xs text-gray-500 mt-1">→ exactamente <strong>1 reserva</strong>, 9 rechazados</div>
</div>

<div v-click class="card text-center">
  <div class="text-2xl mb-1">🔄</div>
  <div class="text-sm font-semibold">El mismo estudiante × 5</div>
  <div class="text-xs text-gray-500 mt-1">→ <strong>1 sola reserva</strong>, el contador sube 1</div>
</div>

<div v-click class="card text-center">
  <div class="text-2xl mb-1">✅</div>
  <div class="text-sm font-semibold">Fallo de transacción</div>
  <div class="text-xs text-gray-500 mt-1">→ reservas y contadores <strong>sin cambios</strong></div>
</div>

</div>

<div v-click class="mt-5 card text-xs">
  Probado con integración real contra DynamoDB Local en Docker.
  DynamoDB serializa las transacciones sobre el mismo ítem, por lo que no hubo <code>TransactionConflict</code> en local;
  la lógica de reintentos (hasta 5 veces, espera aleatoria de 20–200 ms) se prueba con conflictos simulados en memoria.
</div>

<!--
45 s — atomicidad.
-->

---
layout: default
---

# ODS 4 — tres cifras que no se mezclan

<div class="grid grid-cols-3 gap-4 mt-6">

<div class="metric">
  <div class="num coral">2</div>
  <div class="label">Cupos externos ofrecidos</div>
  <div class="text-xs text-gray-400 mt-1">= cupoExterno del evento,<br>no cambia con las reservas</div>
</div>

<div class="metric">
  <div class="num" style="color:#7B5CD6">2</div>
  <div class="label">Reservas externas</div>
  <div class="text-xs text-gray-400 mt-1">estudiantes de otra<br>universidad que reservaron</div>
</div>

<div class="metric">
  <div class="num" style="color:#22C55E">1</div>
  <div class="label">Asistencias externas</div>
  <div class="text-xs text-gray-400 mt-1">confirmadas por<br>el organizador</div>
</div>

</div>

<div v-click class="mt-6 card text-sm">

**Desglose por universidad del visitante**

| Universidad | Reservas | Asistencias |
|---|---|---|
| <span class="uni-dot dot-espol mr-1"></span> ESPOL | 0 | 0 |
| <span class="uni-dot dot-ug mr-1"></span> UG | 2 | 1 |
| <span class="uni-dot dot-ucsg mr-1"></span> UCSG | 0 | 0 |

Los internos van en un bloque aparte que nunca se suma a los externos.

</div>

<div v-click class="mt-4 card text-xs">
  Una segunda marca de asistencia responde <strong>"Ya estaba registrada"</strong> y los conteos no cambian.
  Verificado con <strong>fast-check</strong> (Property 14: idempotencia, 200 iteraciones).
</div>

<!--
45 s — el valor para el ODS 4.
-->

---
layout: default
---

# Arquitectura en AWS

<div class="mt-2">

```mermaid {scale: 0.72}
flowchart LR
  U["🌐 Navegador\nmóvil"] -->|HTTPS| AMP["Amplify Hosting\nSPA + CSP + HSTS"]
  U -->|"SRP sign-up/in\nrevocación"| COG["Cognito User Pool\ncliente público · plan Lite"]
  COG -->|PreSignUp| PRE["λ pre-registro\ndominio y tope"]
  COG -->|PostConfirmation| POST["λ post-confirmación\nRegistro_Cuenta"]
  U -->|"Bearer Token_Acceso"| GW["API Gateway HTTP API\nautorizador JWT · throttling"]
  GW --> API["λ API\nHono + @pasate/core"]
  API --> DB[("DynamoDB\ntabla única · on-demand")]
  PRE --> DB
  POST --> DB
  API --> CW["CloudWatch Logs\n14 días"]
  GW --> CW
  CW --> AL["Alarmas\n5xx + errores"]
  AL --> SNS["SNS"]
  BUD["Budgets 5 USD\nalerta 80 %"] --> SNS
  SNS --> M["📧 Correo"]
```

</div>

<div v-click class="mt-4 card text-xs">
  Todo definido como código con <strong>AWS CDK en TypeScript</strong> (<code>infra/lib/pasate-stack.ts</code>).
  Genera la plantilla CloudFormation con <code>npm run synth -w @pasate/infra</code>.
  IAM mínimo por función, sin <code>*</code> en acciones ni recursos.
  Costo esperado: &lt; 1 USD/mes con el volumen de la demo.
</div>

<!--
30 s — arquitectura.
-->

---
layout: default
---

# Calidad: 783 pruebas, 0 fallos

<div class="grid grid-cols-2 gap-5 mt-5">

<div>

**Propiedades verificadas con fast-check**

<div class="space-y-2 text-sm mt-2">

<div v-click class="card text-xs">
  <strong>P10 · Precedencia de motivos</strong> — el resultado siempre es el primero que aplica. 200 iteraciones.
</div>
<div v-click class="card text-xs">
  <strong>P11 · Bolsas separadas</strong> — ninguna reserva interna toca el cupo externo ni al revés. 200 iteraciones.
</div>
<div v-click class="card text-xs">
  <strong>P6 · Equivalencia</strong> — lo que muestra la ficha coincide con lo que responde el servidor al reservar.
</div>
<div v-click class="card text-xs">
  <strong>P14 · Idempotencia</strong> — k marcas de asistencia dejan el mismo estado que una.
</div>
<div v-click class="card text-xs">
  <strong>P1 · Campos del cliente ignorados</strong> — inyectar universidad, rol o club en el cuerpo no cambia ninguna decisión.
</div>

</div>

</div>

<div>

**Por grupo**

<table class="mt-2 w-full">
<tr><th>Grupo</th><th>Qué cubre</th></tr>
<tr><td>core</td><td>Reglas puras, validaciones, tiempo</td></tr>
<tr><td>api</td><td>App Hono + memoria: motivos, CORS, logs</td></tr>
<tr><td>api-integración</td><td>Concurrencia real en DynamoDB Local</td></tr>
<tr><td>web</td><td>Interfaz por rol, reserva, panel</td></tr>
<tr><td>infra</td><td>Aserciones CDK: JWT, IAM, CSP, alarmas</td></tr>
<tr><td>scripts</td><td>Seed, smoke, flujo E2E</td></tr>
</table>

<div v-click class="mt-4 card text-xs">
  Prueba de humo en AWS: inicio de sesión, reserva, conteos, <strong>p95 de 222 ms</strong> en 50 reservas (<code>&lt; 1 000 ms</code>).
  Lighthouse móvil (AWS real): <strong>rendimiento 100 · accesibilidad 100</strong>.
</div>

</div>

</div>

<!--
45 s — calidad y pruebas.
-->

---
layout: two-cols
---

# La interfaz

<div class="mt-4 space-y-3">

<div v-click class="card text-sm">
  <strong>Mobile-first, 360 px</strong> — sin desplazamiento horizontal. Barra inferior por rol.
</div>

<div v-click class="card text-sm">
  <strong>Accesibilidad</strong> — contraste ≥ 4.5:1 en todos los pares de tokens, foco visible, áreas táctiles ≥ 44 px.
</div>

<div v-click class="card text-sm">
  <strong>El motivo siempre visible</strong> — el botón Reservar se mantiene aunque el estudiante no pueda reservar; la decisión la toma el servidor, no la interfaz.
</div>

<div v-click class="card text-sm">
  <strong>Identidad de marca</strong> — Poppins, marino <code>#141A2A</code>, coral <code>#FC6651</code> y crema <code>#F7F7F1</code>.
</div>

</div>

::right::

<div class="pl-6 pt-6 grid grid-cols-2 gap-3">
  <img src="../docs/capturas/ingresar-360.webp" alt="Pantalla de ingreso" class="rounded-xl shadow" style="max-height: 220px; width: auto; margin: 0 auto;">
  <img src="../docs/capturas/ficha-evento-360.webp" alt="Ficha de evento" class="rounded-xl shadow" style="max-height: 220px; width: auto; margin: 0 auto;">
  <img src="../docs/capturas/catalogo-360.webp" alt="Catálogo" class="rounded-xl shadow" style="max-height: 220px; width: auto; margin: 0 auto;">
  <img src="../docs/capturas/panel-organizador-360.webp" alt="Panel del organizador" class="rounded-xl shadow" style="max-height: 220px; width: auto; margin: 0 auto;">
</div>

<!--
30 s — mostrar la interfaz.
-->

---
layout: default
---

# Límites del MVP y próximos pasos

<div class="grid grid-cols-2 gap-6 mt-5">

<div>

**En esta entrega ✅**

<div class="text-sm space-y-1 mt-2">

- Publicar eventos con políticas de inscripción
- Catálogo con motivo de restricción visible
- Reserva atómica sin duplicados ni sobreventa
- Instrucciones de acceso al campus
- Marca de asistencia idempotente
- Panel ODS 4 (tres cifras separadas + desglose)
- Registro de estudiantes con dominios demo
- Mi perfil por rol
- Despliegue en AWS con CDK

</div>

</div>

<div>

**Para enero 🗓**

<div class="text-sm space-y-1 mt-2">

<div class="text-gray-500">Pospuesto por tiempo</div>

- Perfiles públicos y privados de club
- Vista de Indicadores ODS 4 por universidad

<div class="text-gray-500 mt-3">Enero (roadmap)</div>

- Lista de espera, cancelación de reservas
- QR, notificaciones push
- Verificación institucional con dominio real
- Búsqueda de colaboradores y proyectos
- Multicampus real

</div>

</div>

</div>

<div v-click class="mt-5 card text-xs">
  Los AWS Student Builder Groups de ESPOL, UG y UCSG son candidatos al piloto.
  IEEE UCSG y Computer Society ESPOL, posibles incorporaciones.
  <strong>Todos los datos son de demostración.</strong> No hay alianzas confirmadas.
</div>

<!--
30 s — scope y roadmap.
-->

---
layout: cover
class: cover-bg text-white
---

<div class="flex items-center gap-4 mb-10">
  <svg width="52" height="52" viewBox="0 0 100 100" fill="none" xmlns="http://www.w3.org/2000/svg">
    <rect x="12" y="10" width="12" height="80" fill="white"/>
    <rect x="12" y="10" width="52" height="12" fill="white"/>
    <path d="M24 10 Q76 10 76 46 Q76 70 48 70 L24 70" stroke="white" stroke-width="12" fill="none"/>
    <path d="M20 58 Q50 44 80 58" stroke="#FC6651" stroke-width="8" stroke-linecap="round" fill="none"/>
  </svg>
  <span class="text-4xl font-bold tracking-tight">Pásate</span>
</div>

<h2 class="text-white text-3xl mb-6 leading-snug">
  Un estudiante. Tres universidades.<br>
  <span class="text-coral">Un cupo que nadie pierde.</span>
</h2>

<div class="flex gap-6 mt-8 text-sm text-gray-300">
  <div>
    <div class="text-white font-bold text-xl">783</div>
    <div>pruebas</div>
  </div>
  <div>
    <div class="text-white font-bold text-xl">222 ms</div>
    <div>p95 en AWS</div>
  </div>
  <div>
    <div class="text-white font-bold text-xl">100</div>
    <div>Lighthouse rendimiento</div>
  </div>
  <div>
    <div class="text-white font-bold text-xl">&lt; 1 USD</div>
    <div>al mes</div>
  </div>
</div>

<div class="flex gap-3 mt-10">
  <a href="https://main.d17s8katu3bin1.amplifyapp.com" class="bg-white text-marino px-5 py-2 rounded-full font-semibold text-sm">
    Ver demo →
  </a>
  <a href="https://github.com/derekeliasccg/pasate_sc" class="border border-white text-white px-5 py-2 rounded-full font-semibold text-sm">
    GitHub
  </a>
</div>

<!--
Cierre. Dejar la URL en pantalla mientras hay preguntas.
-->
