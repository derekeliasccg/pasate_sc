import { defineConfig } from 'vitest/config';
import { proyectos } from './vitest.workspace.ts';

export default defineConfig({
  test: {
    projects: proyectos,
  },
});
