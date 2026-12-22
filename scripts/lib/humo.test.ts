// Prueba_Humo sin red: percentil, paso fallido con código de salida y reset en `finally`.
// El recorrido completo contra la API real está en `test/humo.integracion.test.ts`.
import { describe, expect, it, vi } from 'vitest';
import { codigoSalida, ejecutarHumo, PASO_CONTRASENA, percentil, type DependenciasHumo, type FetchHumo } from './humo';

const SALIDAS = { apiUrl: 'https://api.ejemplo.test', webUrl: 'https://main.d123.amplifyapp.com' };
const CONTRASENA = 'prueba-humo-2026';

const respuesta = (status: number, cuerpo: unknown) => ({ status, text: async () => JSON.stringify(cuerpo) });

function depsCon(fetch: FetchHumo, extra: Partial<DependenciasHumo> = {}) {
  const lineas: string[] = [];
  const restablecer = vi.fn(async () => undefined);
  const deps: DependenciasHumo = {
    salidas: SALIDAS,
    contrasena: CONTRASENA,
    iniciarSesion: async (correo) => `token-de-${correo.split('@')[0]}`,
    fetch,
    restablecer,
    log: (l) => lineas.push(l),
    ...extra,
  };
  return { deps, lineas, restablecer };
}

describe('percentil', () => {
  it('R21.1 usa el rango más cercano: con 50 valores, el p95 es el valor 48 ordenado', () => {
    const valores = Array.from({ length: 50 }, (_, i) => 50 - i);
    expect(percentil(valores, 0.95)).toBe(48);
    expect(percentil([7], 0.95)).toBe(7);
    expect(percentil([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20], 0.95)).toBe(19);
    expect(() => percentil([], 0.95)).toThrow();
  });
});

describe('ejecutarHumo', () => {
  it('R21.5 con una contraseña con espacios falla antes del primer paso, sin solicitudes ni reset', async () => {
    const fetch = vi.fn<FetchHumo>(async () => respuesta(200, {}));
    const iniciarSesion = vi.fn(async () => 'token');
    const { deps, lineas, restablecer } = depsCon(fetch, { contrasena: `${CONTRASENA} `, iniciarSesion });
    const r = await ejecutarHumo(deps);

    expect(r).toMatchObject({ ok: false, pasoFallido: PASO_CONTRASENA });
    expect(r.mensaje).toMatch(/espacios/);
    expect(codigoSalida(r)).not.toBe(0);
    expect(fetch).not.toHaveBeenCalled();
    expect(iniciarSesion).not.toHaveBeenCalled();
    expect(restablecer).not.toHaveBeenCalled();
    expect(lineas).toEqual([expect.stringMatching(/^FALLO\s+contraseña demo: /)]);
    expect(lineas.join('\n')).not.toContain(CONTRASENA);
  });

  it('R21.5 R21.6 un paso que falla devuelve código ≠ 0 con el nombre del paso y el reset se ejecuta igual', async () => {
    const fetch: FetchHumo = async (url) => {
      if (url.endsWith('/salud')) return respuesta(200, { estado: 'ok' });
      if (url.endsWith('/yo')) return respuesta(200, { rol: 'ORGANIZADOR', universidad: 'UG' });
      return respuesta(500, { codigo: 'ERROR_INTERNO' });
    };
    const { deps, lineas, restablecer } = depsCon(fetch);
    const r = await ejecutarHumo(deps);

    expect(r).toMatchObject({ ok: false, pasoFallido: 'perfil estudiante' });
    expect(codigoSalida(r)).not.toBe(0);
    expect(restablecer).toHaveBeenCalledTimes(1);
    expect(lineas).toContainEqual(expect.stringMatching(/^FALLO\s+perfil estudiante: /));
    expect(lineas.at(-1)).toMatch(/^OK\s+restablecer datos demo/);
    expect(lineas.join('\n')).not.toContain('token-de-');
    expect(lineas.join('\n')).not.toContain(CONTRASENA);
  });

  it('R21.5 el error de una solicitud indica estado, codigo e idSolicitud; si el reset también falla se informa', async () => {
    const fetch: FetchHumo = async () => respuesta(503, { codigo: 'CONFLICTO_TEMPORAL', idSolicitud: 'id-123' });
    const { deps, lineas } = depsCon(fetch, {
      restablecer: async () => {
        throw new Error('sin conexión');
      },
    });
    const r = await ejecutarHumo(deps);
    expect(r).toMatchObject({ ok: false, pasoFallido: 'salud' });
    expect(r.mensaje).toBe('GET /salud: se esperaba 200 y se recibió 503 CONFLICTO_TEMPORAL (idSolicitud id-123).');
    expect(lineas).toContainEqual('FALLO  restablecer datos demo: sin conexión');
  });

  it('R21.4 POST lleva Origin de la web y Authorization; GET sin Origin', async () => {
    const vistos: Array<{ url: string; method: string; headers: Record<string, string> }> = [];
    const fetch: FetchHumo = async (url, init) => {
      vistos.push({ url, method: init.method, headers: init.headers });
      if (url.endsWith('/salud')) return respuesta(200, { estado: 'ok' });
      if (url.endsWith('/yo')) {
        return init.headers.Authorization === 'Bearer token-de-lucia.mendoza'
          ? respuesta(200, { rol: 'ESTUDIANTE', universidad: 'UG' })
          : respuesta(200, { rol: 'ORGANIZADOR', universidad: 'ESPOL', clubId: 'demo-club-espol-robotica' });
      }
      if (init.method === 'GET') {
        return respuesta(200, {
          conteos: { ofrecidos: 2, reservasExternas: 1, asistenciasExternas: 0, porUniversidad: { UG: { reservas: 1, asistencias: 0 } }, internas: { reservas: 0, asistencias: 0 } },
        });
      }
      return respuesta(409, { codigo: 'YA_RESERVADO', idSolicitud: 'id-9' });
    };
    const { deps } = depsCon(fetch);
    const r = await ejecutarHumo(deps);
    expect(r).toMatchObject({ ok: false, pasoFallido: 'reserva' });
    const post = vistos.find((v) => v.method === 'POST');
    expect(post?.headers).toMatchObject({ Origin: SALIDAS.webUrl, 'Content-Type': 'application/json', Authorization: 'Bearer token-de-lucia.mendoza' });
    expect(vistos.filter((v) => v.method === 'GET').every((v) => !('Origin' in v.headers))).toBe(true);
    expect(vistos[0]?.url).toBe('https://api.ejemplo.test/salud');
  });
});
