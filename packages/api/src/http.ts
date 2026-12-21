// Utilidades HTTP compartidas por las rutas.
import type { Context } from 'hono';
import { ErrorPasate } from '@pasate/core';

/** Lee el cuerpo JSON o lanza 400 `VALIDACION` si no es JSON válido. */
export async function leerJson(c: Context): Promise<unknown> {
  try {
    return await c.req.json();
  } catch {
    throw new ErrorPasate('VALIDACION', 400, 'Revisa los campos marcados.', [
      { campo: 'cuerpo', mensaje: 'El cuerpo de la solicitud debe ser JSON válido.' },
    ]);
  }
}

/** Token de la cabecera `Authorization: Bearer <token>`, o `null`. */
export function tokenBearer(c: Context): string | null {
  const valor = c.req.header('authorization');
  if (!valor) return null;
  const m = /^Bearer\s+([A-Za-z0-9._~+/=-]+)$/i.exec(valor.trim());
  return m?.[1] ?? null;
}
