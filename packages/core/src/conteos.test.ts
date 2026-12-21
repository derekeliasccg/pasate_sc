import { describe, expect, it } from 'vitest';
import { calcularConteosEvento, particionarPorMomento, proyectarEstudianteParaOrganizador, sumarConteos } from './conteos';
import type { RegistroCuenta, Reserva, Universidad } from './tipos';

const AHORA = new Date('2026-12-21T15:00:00.000Z');
const HORA_MS = 60 * 60 * 1000;

const eventoEspol = { id: 'ev-espol', cupoExterno: 4, universidadAnfitriona: 'ESPOL' as const };

function res(sub: string, universidadEstudiante: Universidad, asistio = false, eventoId = eventoEspol.id): Reserva {
  return {
    eventoId,
    sub,
    universidadEstudiante,
    universidadAnfitriona: 'ESPOL',
    tipo: universidadEstudiante === 'ESPOL' ? 'INTERNA' : 'EXTERNA',
    creadaEn: AHORA,
    ...(asistio ? { asistenciaEn: AHORA } : {}),
    esDemo: true,
  };
}

// Caso típico: 2 externas de UG (1 asistió), 1 externa de UCSG (asistió), 2 internas (1 asistió).
const reservasTipicas = [
  res('ug-1', 'UG', true),
  res('ug-2', 'UG'),
  res('ucsg-1', 'UCSG', true),
  res('espol-1', 'ESPOL', true),
  res('espol-2', 'ESPOL'),
];

describe('calcularConteosEvento', () => {
  it('R12.4 ofrecidos es el Cupo_Externo configurado y no cambia con las reservas', () => {
    expect(calcularConteosEvento(eventoEspol, []).ofrecidos).toBe(4);
    expect(calcularConteosEvento(eventoEspol, reservasTipicas).ofrecidos).toBe(4);
  });

  it('R12.5 cuenta reservas externas, asistencias externas y el desglose por Universidad del estudiante', () => {
    const c = calcularConteosEvento(eventoEspol, reservasTipicas);
    expect(c.reservasExternas).toBe(3);
    expect(c.asistenciasExternas).toBe(2);
    expect(c.porUniversidad).toEqual({
      ESPOL: { reservas: 0, asistencias: 0 },
      UG: { reservas: 2, asistencias: 1 },
      UCSG: { reservas: 1, asistencias: 1 },
    });
  });

  it('R12.5 ignora las reservas de otros eventos', () => {
    const c = calcularConteosEvento(eventoEspol, [...reservasTipicas, res('ug-otro', 'UG', true, 'ev-otro')]);
    expect(c.reservasExternas).toBe(3);
    expect(c.asistenciasExternas).toBe(2);
  });

  it('R12.5 clasifica con la Universidad del estudiante y la anfitriona del evento, no con reserva.tipo', () => {
    const marcadaMal: Reserva = { ...res('ug-x', 'UG'), tipo: 'INTERNA' };
    const c = calcularConteosEvento(eventoEspol, [marcadaMal]);
    expect(c.reservasExternas).toBe(1);
    expect(c.internas.reservas).toBe(0);
  });

  it('R12.5 sin reservas, las tres universidades aparecen en 0', () => {
    const c = calcularConteosEvento(eventoEspol, []);
    expect(Object.keys(c.porUniversidad).sort()).toEqual(['ESPOL', 'UCSG', 'UG']);
    expect(c.reservasExternas + c.asistenciasExternas + c.internas.reservas + c.internas.asistencias).toBe(0);
  });

  it('R12.6 asistencias externas ≤ reservas externas ≤ ofrecidos en un caso típico', () => {
    const c = calcularConteosEvento(eventoEspol, reservasTipicas);
    expect(c.asistenciasExternas).toBeLessThanOrEqual(c.reservasExternas);
    expect(c.reservasExternas).toBeLessThanOrEqual(c.ofrecidos);
  });

  it('R12.7 la suma del desglose por Universidad es igual a los totales externos', () => {
    const c = calcularConteosEvento(eventoEspol, reservasTipicas);
    const filas = Object.values(c.porUniversidad);
    expect(filas.reduce((s, f) => s + f.reservas, 0)).toBe(c.reservasExternas);
    expect(filas.reduce((s, f) => s + f.asistencias, 0)).toBe(c.asistenciasExternas);
  });

  it('R12.3 las reservas internas van aparte y no se suman a los valores externos', () => {
    const soloInternas = calcularConteosEvento(eventoEspol, [res('espol-1', 'ESPOL', true), res('espol-2', 'ESPOL')]);
    expect(soloInternas.internas).toEqual({ reservas: 2, asistencias: 1 });
    expect(soloInternas.reservasExternas).toBe(0);
    expect(soloInternas.asistenciasExternas).toBe(0);
    expect(soloInternas.porUniversidad.ESPOL).toEqual({ reservas: 0, asistencias: 0 });
  });
});

describe('sumarConteos', () => {
  it('R12.8 suma campo a campo los conteos de dos eventos del club', () => {
    const otroEventoEspol = { id: 'ev-2', cupoExterno: 2, universidadAnfitriona: 'ESPOL' as const };
    const a = calcularConteosEvento(eventoEspol, reservasTipicas);
    const b = calcularConteosEvento(otroEventoEspol, [res('ucsg-2', 'UCSG', true, 'ev-2'), res('espol-3', 'ESPOL', false, 'ev-2')]);
    expect(sumarConteos([a, b])).toEqual({
      ofrecidos: 6,
      reservasExternas: 4,
      asistenciasExternas: 3,
      porUniversidad: {
        ESPOL: { reservas: 0, asistencias: 0 },
        UG: { reservas: 2, asistencias: 1 },
        UCSG: { reservas: 2, asistencias: 2 },
      },
      internas: { reservas: 3, asistencias: 1 },
    });
  });

  it('R12.8 la lista vacía da todo en 0', () => {
    expect(sumarConteos([])).toEqual({
      ofrecidos: 0,
      reservasExternas: 0,
      asistenciasExternas: 0,
      porUniversidad: {
        ESPOL: { reservas: 0, asistencias: 0 },
        UG: { reservas: 0, asistencias: 0 },
        UCSG: { reservas: 0, asistencias: 0 },
      },
      internas: { reservas: 0, asistencias: 0 },
    });
  });

  it('R12.8 no modifica los conteos recibidos', () => {
    const a = calcularConteosEvento(eventoEspol, reservasTipicas);
    const copia = structuredClone(a);
    sumarConteos([a, a]);
    expect(a).toEqual(copia);
  });
});

describe('particionarPorMomento', () => {
  const ev = (id: string, inicioH: number, finH: number) => ({
    id,
    inicio: new Date(AHORA.getTime() + inicioH * HORA_MS),
    fin: new Date(AHORA.getTime() + finH * HORA_MS),
  });
  const ids = (lista: { id: string }[]) => lista.map((e) => e.id);

  it('R11.1 separa próximos (inicio ascendente) y pasados (inicio descendente), con fin === ahora como pasado', () => {
    const lista = [ev('futuro-2', 48, 50), ev('pasado-viejo', -72, -70), ev('borde', -2, 0), ev('en-curso', -1, 1), ev('futuro-1', 24, 26)];
    const copia = [...lista];
    const { proximos, pasados } = particionarPorMomento(lista, AHORA);
    expect(ids(proximos)).toEqual(['en-curso', 'futuro-1', 'futuro-2']);
    expect(ids(pasados)).toEqual(['borde', 'pasado-viejo']);
    expect(lista).toEqual(copia);
  });

  it('R11.1 sin eventos devuelve dos listas vacías', () => {
    expect(particionarPorMomento([], AHORA)).toEqual({ proximos: [], pasados: [] });
  });
});

describe('proyectarEstudianteParaOrganizador', () => {
  const registro: RegistroCuenta = {
    sub: 'sub-ug-1',
    universidad: 'UG',
    rol: 'ESTUDIANTE',
    correo: 'ana.demo@ug.demo.test',
    nombre: 'Ana',
    apellido: 'Demo',
    carrera: 'Ingeniería en Sistemas',
    semestre: 5,
    intereses: ['robótica'],
    presentacion: 'Hola',
    esDemo: true,
    creadoPorRegistro: false,
  };

  it('R3.9 devuelve solo nombre, apellido, Universidad y carrera, sin correo, sub, intereses ni presentación', () => {
    const p = proyectarEstudianteParaOrganizador(registro);
    expect(p).toEqual({ nombre: 'Ana', apellido: 'Demo', universidad: 'UG', carrera: 'Ingeniería en Sistemas' });
    expect(Object.keys(p).sort()).toEqual(['apellido', 'carrera', 'nombre', 'universidad']);
  });

  it('R11.2 sin carrera devuelve carrera vacía', () => {
    const sinCarrera: RegistroCuenta = { ...registro };
    delete sinCarrera.carrera;
    expect(proyectarEstudianteParaOrganizador(sinCarrera).carrera).toBe('');
  });
});
