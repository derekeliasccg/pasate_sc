// Pruebas de `esperarHasta` (revisión de Codex 7.3). No necesitan DynamoDB Local.
import { describe, expect, it } from 'vitest';
import { esperarHasta } from './esperar';

interface Lectura {
  estado: number;
  cuerpo: { reservas?: string[]; codigo?: string };
}

/** Devuelve las lecturas en orden y repite la última; cuenta cuántas se pidieron. */
function lector(secuencia: Lectura[]) {
  let i = 0;
  const leer = async () => {
    const r = secuencia[Math.min(i, secuencia.length - 1)]!;
    i++;
    return r;
  };
  return { leer, lecturas: () => i };
}

const contiene = (id: string) => (r: Lectura) => r.cuerpo.reservas?.includes(id) ?? false;

describe('esperarHasta para lecturas de GSI2', () => {
  it('R18.10 resuelve cuando una lectura sin el dato va seguida de otra que lo incluye', async () => {
    const sin: Lectura = { estado: 200, cuerpo: { reservas: [] } };
    const con: Lectura = { estado: 200, cuerpo: { reservas: ['evento-1'] } };
    const l = lector([sin, con]);

    const r = await esperarHasta(l.leer, contiene('evento-1'), { plazoMs: 1000, intervaloMs: 10 });

    expect(r).toBe(con);
    expect(l.lecturas()).toBe(2);
  });

  it('R18.10 falla con un mensaje claro al agotar el plazo si el dato no aparece nunca', async () => {
    const l = lector([{ estado: 200, cuerpo: { reservas: [] } }]);

    await expect(
      esperarHasta(l.leer, contiene('evento-1'), { plazoMs: 150, intervaloMs: 20, descripcion: 'la reserva en Mis reservas' }),
    ).rejects.toThrow(/Esperando la reserva en Mis reservas: no se cumplió en el plazo de 150 ms \(\d+ lecturas\)/);
    expect(l.lecturas()).toBeGreaterThan(1);
  });

  it('R18.10 falla de inmediato ante un estado HTTP inesperado, sin agotar el plazo', async () => {
    const l = lector([
      { estado: 200, cuerpo: { reservas: [] } },
      { estado: 403, cuerpo: { codigo: 'PROHIBIDO' } },
    ]);
    const inicio = Date.now();

    await expect(esperarHasta(l.leer, contiene('evento-1'), { plazoMs: 5000, intervaloMs: 10 })).rejects.toThrow(
      'estado HTTP inesperado 403 (se esperaba 200), código PROHIBIDO, en la lectura 2.',
    );
    expect(l.lecturas()).toBe(2);
    expect(Date.now() - inicio).toBeLessThan(1000);
  });
});
