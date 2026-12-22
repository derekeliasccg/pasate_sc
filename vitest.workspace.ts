import { fileURLToPath } from 'node:url';
import { defineProject } from 'vitest/config';
// Un proyecto de Vitest por workspace. `vitest.config.ts` los carga en `test.projects`
// (Vitest 4+ ya no lee este archivo por sí solo). `npm test` los ejecuta todos.
//
// Las pruebas que necesitan DynamoDB Local (`*.integracion.test.ts`) van en proyectos aparte
// (`api-integracion`, `scripts-integracion`) con un `globalSetup` que comprueba la conexión una
// sola vez. `npm run test:unit` ejecuta solo los proyectos sin Docker.

const INTEGRACION = 'test/**/*.integracion.test.ts';
const BUILD_WEB = 'src/**/*.build.test.ts';
const DYNAMO_LOCAL = fileURLToPath(new URL('./packages/api/test/apoyo/dynamoLocal.global.ts', import.meta.url));

export const proyectos = [
  defineProject({
    test: {
      name: 'core',
      root: './packages/core',
      include: ['src/**/*.test.ts'],
      environment: 'node',
    },
  }),
  defineProject({
    test: {
      name: 'api',
      root: './packages/api',
      include: ['src/**/*.test.ts', 'test/**/*.test.ts'],
      exclude: [INTEGRACION],
      environment: 'node',
      // Las pruebas de propiedad hacen cientos de solicitudes HTTP por caso; con todos los
      // workspaces en paralelo superan el límite por defecto de 5 s.
      testTimeout: 60_000,
    },
  }),
  defineProject({
    test: {
      name: 'api-integracion',
      root: './packages/api',
      include: [INTEGRACION],
      environment: 'node',
      globalSetup: [DYNAMO_LOCAL],
      testTimeout: 60_000,
    },
  }),
  defineProject({
    // Reutiliza la configuración de Vite de la web (plugin de React).
    extends: './packages/web/vite.config.ts',
    test: {
      name: 'web',
      root: './packages/web',
      include: ['src/**/*.test.{ts,tsx}'],
      exclude: [BUILD_WEB],
      environment: 'jsdom',
      setupFiles: ['./src/prueba/preparar.ts'],
    },
  }),
  defineProject({
    // Pruebas que ejecutan `vite build` de la web (meta CSP de index.html): entorno node.
    test: {
      name: 'web-build',
      root: './packages/web',
      include: [BUILD_WEB],
      environment: 'node',
      testTimeout: 120_000,
    },
  }),
  defineProject({
    test: {
      name: 'infra',
      root: './infra',
      include: ['test/**/*.test.ts'],
      environment: 'node',
      // Cada síntesis de PasateStack tarda segundos con todos los workspaces en paralelo.
      testTimeout: 60_000,
    },
  }),
  defineProject({
    test: {
      name: 'scripts',
      root: './scripts',
      include: ['**/*.test.ts'],
      exclude: ['**/node_modules/**', INTEGRACION],
      environment: 'node',
    },
  }),
  defineProject({
    test: {
      name: 'scripts-integracion',
      root: './scripts',
      include: [INTEGRACION],
      environment: 'node',
      globalSetup: [DYNAMO_LOCAL],
    },
  }),
];
export default proyectos;
