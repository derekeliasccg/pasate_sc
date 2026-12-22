import { defineProject } from 'vitest/config';

// Un proyecto de Vitest por workspace. `vitest.config.ts` los carga en `test.projects`
// (Vitest 4+ ya no lee este archivo por sí solo). `npm test` los ejecuta todos.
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
      environment: 'node',
      // Las pruebas de propiedad hacen cientos de solicitudes HTTP por caso; con todos los
      // workspaces en paralelo superan el límite por defecto de 5 s.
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
      environment: 'jsdom',
      setupFiles: ['./src/prueba/preparar.ts'],
    },
  }),
  defineProject({
    test: {
      name: 'infra',
      root: './infra',
      include: ['test/**/*.test.ts'],
      environment: 'node',
    },
  }),
  defineProject({
    test: {
      name: 'scripts',
      root: './scripts',
      include: ['**/*.test.ts'],
      exclude: ['**/node_modules/**'],
      environment: 'node',
    },
  }),
];

export default proyectos;
