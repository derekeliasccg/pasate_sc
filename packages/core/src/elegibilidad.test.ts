import { describe, expect, it } from 'vitest';
import {
  ESTADO_HTTP_MOTIVO,
  ORDEN_MOTIVOS,
  TEXTO_MOTIVO,
  clasificar,
  evaluarElegibilidad,
  type EventoElegible,
} from './elegibilidad';
import type { CuentaAutorizada, EstadoCupos } from './tipos';

const AHORA = new Date('2026-12-21T15:00:00.000Z');
const INICIO = new Date('2026-12-22T15:00:00.000Z');

function evento(cambios: Partial<EventoElegible> = {}): EventoElegible {
  return {
    inicio: INICIO,
    politica: 'PUBLICO_GENERAL',
    invitadas: [],
    universidadAnfitriona: 'ESPOL',
    aforo: 10,
    cupoExterno: 4,
    ...cambios,
  };
}

const estEspol: CuentaAutorizada = { sub: 'est-espol', universidad: 'ESPOL', rol: 'ESTUDIANTE' };
const estUg: CuentaAutorizada = { sub: 'est-ug', universidad: 'UG', rol: 'ESTUDIANTE' };
const estUcsg: CuentaAutorizada = { sub: 'est-ucsg', universidad: 'UCSG', rol: 'ESTUDIANTE' };
const orgEspol: CuentaAutorizada = { sub: 'org-espol', universidad: 'ESPOL', rol: 'ORGANIZADOR', clubId: 'club-1' };
const libres: EstadoCupos = { reservasInternas: 0, reservasExternas: 0 };

describe('clasificar', () => {
  it('R8.1 es interna si la universidad del estudiante es la anfitriona y externa si no', () => {
    expect(clasificar('ESPOL', 'ESPOL')).toBe('INTERNA');
    expect(clasificar('UG', 'UG')).toBe('INTERNA');
    expect(clasificar('UG', 'ESPOL')).toBe('EXTERNA');
    expect(clasificar('ESPOL', 'UCSG')).toBe('EXTERNA');
  });
});

describe('evaluarElegibilidad: un caso por motivo', () => {
  it('R8.2 un organizador no puede reservar: NO_ES_ESTUDIANTE, sin cupos disponibles', () => {
    expect(evaluarElegibilidad(orgEspol, evento(), libres, false, AHORA)).toEqual({
      estado: 'NO_PUEDE_RESERVAR',
      motivo: 'NO_ES_ESTUDIANTE',
      texto: 'Solo los estudiantes pueden reservar.',
      disponibles: null,
    });
  });

  it('R8.3 un evento cuyo inicio ya pasó: EVENTO_INICIADO', () => {
    const r = evaluarElegibilidad(estUg, evento({ inicio: new Date('2026-12-20T15:00:00.000Z') }), libres, false, AHORA);
    expect(r).toMatchObject({ estado: 'NO_PUEDE_RESERVAR', motivo: 'EVENTO_INICIADO', disponibles: 4 });
  });

  it('R8.4 un externo en un evento Solo_Propia: SOLO_UNIVERSIDAD_ANFITRIONA', () => {
    const r = evaluarElegibilidad(estUg, evento({ politica: 'SOLO_PROPIA', cupoExterno: 0 }), libres, false, AHORA);
    expect(r).toEqual({
      estado: 'NO_PUEDE_RESERVAR',
      motivo: 'SOLO_UNIVERSIDAD_ANFITRIONA',
      texto: 'Solo para estudiantes de ESPOL.',
      disponibles: 0,
    });
  });

  it('R8.4 un interno sí puede reservar en un evento Solo_Propia', () => {
    const r = evaluarElegibilidad(estEspol, evento({ politica: 'SOLO_PROPIA', cupoExterno: 0 }), libres, false, AHORA);
    expect(r).toEqual({ estado: 'PUEDE_RESERVAR', tipo: 'INTERNA', disponibles: 10 });
  });

  it('R8.5 un externo no invitado en un evento Invitadas: UNIVERSIDAD_NO_INVITADA', () => {
    const e = evento({ politica: 'INVITADAS', invitadas: ['UG'] });
    expect(evaluarElegibilidad(estUcsg, e, libres, false, AHORA)).toEqual({
      estado: 'NO_PUEDE_RESERVAR',
      motivo: 'UNIVERSIDAD_NO_INVITADA',
      texto: 'Este evento admite estudiantes de ESPOL y UG.',
      disponibles: 4,
    });
    expect(evaluarElegibilidad(estUg, e, libres, false, AHORA)).toEqual({
      estado: 'PUEDE_RESERVAR',
      tipo: 'EXTERNA',
      disponibles: 4,
    });
  });

  it('R8.6 un estudiante con reserva previa: YA_RESERVADO', () => {
    expect(evaluarElegibilidad(estUg, evento(), libres, true, AHORA)).toEqual({ estado: 'YA_RESERVADO' });
  });

  it('R8.7 un interno con Cupo_Interno 0 y Cupo_Externo libre: CUPOS_INTERNOS_AGOTADOS', () => {
    const cupos: EstadoCupos = { reservasInternas: 6, reservasExternas: 0 };
    expect(evaluarElegibilidad(estEspol, evento(), cupos, false, AHORA)).toEqual({
      estado: 'NO_PUEDE_RESERVAR',
      motivo: 'CUPOS_INTERNOS_AGOTADOS',
      texto: 'No quedan cupos para estudiantes de ESPOL.',
      disponibles: 0,
    });
  });

  it('R8.8 un externo habilitado con Cupo_Externo 0 y Cupo_Interno libre: CUPOS_EXTERNOS_AGOTADOS', () => {
    const cupos: EstadoCupos = { reservasInternas: 0, reservasExternas: 4 };
    const e = evento({ politica: 'INVITADAS', invitadas: ['UG'] });
    expect(evaluarElegibilidad(estUg, e, cupos, false, AHORA)).toEqual({
      estado: 'NO_PUEDE_RESERVAR',
      motivo: 'CUPOS_EXTERNOS_AGOTADOS',
      texto: 'No quedan cupos para estudiantes de otras universidades.',
      disponibles: 0,
    });
  });
});

describe('evaluarElegibilidad: precedencia', () => {
  const lleno: EstadoCupos = { reservasInternas: 6, reservasExternas: 4 };
  const iniciado = new Date('2026-12-20T15:00:00.000Z');

  it('R8.9 el orden de los motivos es el del requisito', () => {
    expect(ORDEN_MOTIVOS).toEqual([
      'NO_ES_ESTUDIANTE',
      'EVENTO_INICIADO',
      'SOLO_UNIVERSIDAD_ANFITRIONA',
      'UNIVERSIDAD_NO_INVITADA',
      'YA_RESERVADO',
      'CUPOS_INTERNOS_AGOTADOS',
      'CUPOS_EXTERNOS_AGOTADOS',
    ]);
  });

  it('R8.9 con varios motivos a la vez se devuelve el primero que aplica', () => {
    const motivo = (c: CuentaAutorizada, e: EventoElegible, ya: boolean) => {
      const r = evaluarElegibilidad(c, e, lleno, ya, AHORA);
      return r.estado === 'NO_PUEDE_RESERVAR' ? r.motivo : r.estado;
    };
    const soloPropiaIniciado = evento({ politica: 'SOLO_PROPIA', inicio: iniciado });
    const invitadasUg = evento({ politica: 'INVITADAS', invitadas: ['UG'] });

    expect(motivo(orgEspol, soloPropiaIniciado, true)).toBe('NO_ES_ESTUDIANTE');
    expect(motivo(estUg, soloPropiaIniciado, true)).toBe('EVENTO_INICIADO');
    expect(motivo(estUg, evento({ politica: 'SOLO_PROPIA' }), true)).toBe('SOLO_UNIVERSIDAD_ANFITRIONA');
    expect(motivo(estUcsg, invitadasUg, true)).toBe('UNIVERSIDAD_NO_INVITADA');
    expect(motivo(estUg, invitadasUg, true)).toBe('YA_RESERVADO');
    expect(motivo(estEspol, invitadasUg, false)).toBe('CUPOS_INTERNOS_AGOTADOS');
    expect(motivo(estUg, invitadasUg, false)).toBe('CUPOS_EXTERNOS_AGOTADOS');
  });
});

describe('ESTADO_HTTP_MOTIVO y TEXTO_MOTIVO', () => {
  it('R8.10 los motivos de rol y política son 403 y los de tiempo, duplicado y cupos son 409', () => {
    expect(ESTADO_HTTP_MOTIVO).toEqual({
      NO_ES_ESTUDIANTE: 403,
      SOLO_UNIVERSIDAD_ANFITRIONA: 403,
      UNIVERSIDAD_NO_INVITADA: 403,
      EVENTO_INICIADO: 409,
      YA_RESERVADO: 409,
      CUPOS_INTERNOS_AGOTADOS: 409,
      CUPOS_EXTERNOS_AGOTADOS: 409,
    });
  });

  it('R8.5 el texto de UNIVERSIDAD_NO_INVITADA nombra la anfitriona y las invitadas sin repetir', () => {
    const e = evento({ universidadAnfitriona: 'UG', politica: 'INVITADAS', invitadas: ['UCSG', 'ESPOL', 'UCSG'] });
    expect(TEXTO_MOTIVO.UNIVERSIDAD_NO_INVITADA(e)).toBe('Este evento admite estudiantes de UG, ESPOL y UCSG.');
  });

  it('R8.10 cada motivo tiene un texto no vacío en español', () => {
    for (const m of ORDEN_MOTIVOS) expect(TEXTO_MOTIVO[m](evento()).trim()).not.toBe('');
  });
});

describe('reloj inyectado', () => {
  it('R8.14 el mismo evento es elegible antes del inicio y EVENTO_INICIADO justo en el inicio', () => {
    const e = evento();
    const antes = new Date(INICIO.getTime() - 1);
    expect(evaluarElegibilidad(estUg, e, libres, false, antes)).toEqual({ estado: 'PUEDE_RESERVAR', tipo: 'EXTERNA', disponibles: 4 });
    expect(evaluarElegibilidad(estUg, e, libres, false, INICIO)).toMatchObject({
      estado: 'NO_PUEDE_RESERVAR',
      motivo: 'EVENTO_INICIADO',
    });
  });
});
