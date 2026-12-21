import { describe, expect, it } from 'vitest';
import { hashearContrasena, verificarContrasena } from './hashLocal';

describe('hash scrypt de la Identidad_Local', () => {
  it('R17.3 verifica la contraseña correcta y rechaza una incorrecta', async () => {
    const guardado = await hashearContrasena('contrasena-demo-1');
    expect(guardado.hash).not.toContain('contrasena-demo-1');
    await expect(verificarContrasena('contrasena-demo-1', guardado)).resolves.toBe(true);
    await expect(verificarContrasena('contrasena-demo-2', guardado)).resolves.toBe(false);
    await expect(verificarContrasena('', guardado)).resolves.toBe(false);
  });

  it('R17.3 usa una sal aleatoria por usuario', async () => {
    const a = await hashearContrasena('misma-clave-123');
    const b = await hashearContrasena('misma-clave-123');
    expect(a.sal).not.toBe(b.sal);
    expect(a.hash).not.toBe(b.hash);
  });

  it('R17.3 rechaza un hash guardado malformado sin lanzar', async () => {
    await expect(verificarContrasena('x', { hash: 'corto', sal: '' })).resolves.toBe(false);
  });
});
