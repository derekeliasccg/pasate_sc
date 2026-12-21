// Preparación común de las pruebas de la web (entorno jsdom).
import { cleanup } from '@testing-library/react';
import { afterEach } from 'vitest';
import { borrarTokenDeCookie } from '../auth/cookies';

afterEach(() => {
  cleanup();
  borrarTokenDeCookie();
  localStorage.clear();
  sessionStorage.clear();
});
