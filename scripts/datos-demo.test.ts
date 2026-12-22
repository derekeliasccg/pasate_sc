import { describe, expect, it } from 'vitest';
import {
  capacidadDeBolsa,
  CORREOS_CUENTAS_DEMO,
  CORREOS_DEMO_RESERVADOS,
  cupoInterno,
  esCorreoDemoReservado,
  partesLocales,
  UNIVERSIDADES,
  validarEventoNuevo,
  type Universidad,
} from '@pasate/core';
import { crearDatosDemo, ID_CUENTA, ID_EVENTO } from './datos-demo';

const AHORA = new Date('2026-12-15T17:30:00.000Z'); // 12:30 en Guayaquil
const datos = crearDatosDemo(AHORA);

const DOMINIO: Record<Universidad, string> = {
  ESPOL: '@espol.demo.test',
  UG: '@ug.demo.test',
  UCSG: '@ucsg.demo.test',
};

const evento = (id: string) => {
  const e = datos.eventos.find((x) => x.id === id);
  if (!e) throw new Error(`Falta el evento ${id}`);
  return e;
};

describe('crearDatosDemo', () => {
  it('R4.1 carga ESPOL, UG y UCSG con al menos un club, un organizador por club y dos estudiantes por universidad', () => {
    expect([...datos.universidades]).toEqual([...UNIVERSIDADES]);
    for (const u of UNIVERSIDADES) {
      const clubes = datos.clubes.filter((c) => c.universidad === u);
      expect(clubes.length).toBeGreaterThanOrEqual(1);
      for (const club of clubes) {
        const orgs = datos.cuentas.filter((c) => c.rol === 'ORGANIZADOR' && c.clubId === club.id);
        expect(orgs).toHaveLength(1);
        expect(orgs[0]?.universidad).toBe(u);
      }
      const estudiantes = datos.cuentas.filter((c) => c.rol === 'ESTUDIANTE' && c.universidad === u);
      expect(estudiantes.length).toBeGreaterThanOrEqual(2);
      expect(estudiantes.every((c) => c.clubId === undefined)).toBe(true);
    }
  });

  it('R4.3 los correos de las Cuentas_Demo son exactamente los reservados en el core', () => {
    const correos = datos.cuentas.map((c) => c.correo);
    expect(new Set(correos).size).toBe(correos.length);
    expect([...correos].sort()).toEqual([...CORREOS_DEMO_RESERVADOS].sort());
    for (const [clave, id] of Object.entries(ID_CUENTA)) {
      expect(datos.cuentas.find((c) => c.sub === id)?.correo).toBe(CORREOS_CUENTAS_DEMO[clave as keyof typeof CORREOS_CUENTAS_DEMO]);
    }
    expect(correos.every(esCorreoDemoReservado)).toBe(true);
  });

  it('R4.2 carga clubes de al menos dos Tipos_Club distintos', () => {
    expect(new Set(datos.clubes.map((c) => c.tipo)).size).toBeGreaterThanOrEqual(2);
  });

  it('R4.3 usa correos en el dominio demo de su universidad y nombres de clubes ficticios', () => {
    for (const c of datos.cuentas) expect(c.correo.endsWith(DOMINIO[c.universidad])).toBe(true);
    for (const c of datos.clubes) {
      if (c.correoContacto !== undefined) expect(c.correoContacto.endsWith(DOMINIO[c.universidad])).toBe(true);
      expect(c.nombre).not.toMatch(/AWS|IEEE|Computer Society|Builder|Google|Microsoft/i);
      expect(c.descripcion).toMatch(/ficticio|ficticia/i);
    }
    expect(new Set(datos.cuentas.map((c) => c.correo)).size).toBe(datos.cuentas.length);
  });

  it('R4.3 todo el dataset está marcado como demo y ninguna cuenta viene de registro', () => {
    const todo = [...datos.clubes, ...datos.cuentas, ...datos.eventos, ...datos.reservas];
    expect(todo.every((x) => x.esDemo)).toBe(true);
    expect(datos.cuentas.every((c) => !c.creadoPorRegistro)).toBe(true);
  });

  it('R4.3 los ids son deterministas y no dependen de ahora', () => {
    const otro = crearDatosDemo(new Date('2027-03-01T04:59:00.000Z'));
    const ids = (d: typeof datos) => [
      ...d.clubes.map((c) => c.id),
      ...d.cuentas.map((c) => c.sub),
      ...d.eventos.map((e) => e.id),
      ...d.reservas.map((r) => `${r.eventoId}/${r.sub}`),
    ];
    expect(ids(otro)).toEqual(ids(datos));
    expect(new Set(ids(datos)).size).toBe(ids(datos).length);
  });

  it('R4.6 incluye un evento de ESPOL Solo_Propia sin cupo externo', () => {
    const e = evento(ID_EVENTO.espolSoloPropia);
    expect(e).toMatchObject({ universidadAnfitriona: 'ESPOL', politica: 'SOLO_PROPIA', cupoExterno: 0 });
  });

  it('R4.7 incluye un evento de ESPOL Invitadas con UG y exactamente un cupo externo libre que un estudiante UG puede tomar', () => {
    const e = evento(ID_EVENTO.espolInvitadasUg);
    expect(e).toMatchObject({ universidadAnfitriona: 'ESPOL', politica: 'INVITADAS' });
    expect(e.invitadas).toContain('UG');
    expect(capacidadDeBolsa(e, 'EXTERNA') - e.reservasExternas).toBe(1);
    const conReserva = new Set(datos.reservas.filter((r) => r.eventoId === e.id).map((r) => r.sub));
    const libresUg = datos.cuentas.filter((c) => c.rol === 'ESTUDIANTE' && c.universidad === 'UG' && !conReserva.has(c.sub));
    expect(libresUg.length).toBeGreaterThanOrEqual(1);
  });

  it('R4.8 incluye un evento Publico_General', () => {
    expect(datos.eventos.some((e) => e.politica === 'PUBLICO_GENERAL')).toBe(true);
  });

  it('R4.9 incluye un evento con el cupo externo agotado por reservas demo y cupo interno libre', () => {
    const e = evento(ID_EVENTO.ucsgExternoAgotado);
    const externas = datos.reservas.filter((r) => r.eventoId === e.id && r.tipo === 'EXTERNA');
    expect(e.cupoExterno).toBeGreaterThan(0);
    expect(externas).toHaveLength(e.cupoExterno);
    expect(e.reservasExternas).toBe(e.cupoExterno);
    expect(cupoInterno(e) - e.reservasInternas).toBeGreaterThan(0);
  });

  it('R4.10 todos los eventos empiezan después de ahora y pasan la validación de publicación', () => {
    const momentos = [AHORA, new Date('2026-12-16T04:59:00.000Z') /* 23:59 local */, new Date('2026-12-16T05:00:00.000Z')];
    for (const ahora of momentos) {
      for (const e of crearDatosDemo(ahora).eventos) {
        expect(e.inicio.getTime()).toBeGreaterThan(ahora.getTime());
        const inicio = partesLocales(e.inicio);
        const formulario = {
          ...e,
          fecha: inicio.fecha,
          horaInicio: inicio.hora,
          horaFin: partesLocales(e.fin).hora,
        };
        expect(partesLocales(e.fin).fecha).toBe(inicio.fecha);
        expect(validarEventoNuevo(formulario, e.universidadAnfitriona, ahora)).toMatchObject({ ok: true });
      }
    }
  });

  it('R8.13 los contadores coinciden con las reservas guardadas por bolsa y no superan la capacidad', () => {
    const cuentas = new Map(datos.cuentas.map((c) => [c.sub, c]));
    for (const e of datos.eventos) {
      const propias = datos.reservas.filter((r) => r.eventoId === e.id);
      expect(e.reservasInternas).toBe(propias.filter((r) => r.tipo === 'INTERNA').length);
      expect(e.reservasExternas).toBe(propias.filter((r) => r.tipo === 'EXTERNA').length);
      expect(e.reservasInternas).toBeLessThanOrEqual(capacidadDeBolsa(e, 'INTERNA'));
      expect(e.reservasExternas).toBeLessThanOrEqual(capacidadDeBolsa(e, 'EXTERNA'));
    }
    for (const r of datos.reservas) {
      const c = cuentas.get(r.sub);
      const e = evento(r.eventoId);
      expect(c?.rol).toBe('ESTUDIANTE');
      expect(r.universidadEstudiante).toBe(c?.universidad);
      expect(r.universidadAnfitriona).toBe(e.universidadAnfitriona);
      expect(r.tipo).toBe(c?.universidad === e.universidadAnfitriona ? 'INTERNA' : 'EXTERNA');
      // Una reserva externa demo respeta la Politica_Inscripcion del evento.
      if (r.tipo === 'EXTERNA') {
        expect(e.politica).not.toBe('SOLO_PROPIA');
        if (e.politica === 'INVITADAS') expect(e.invitadas).toContain(r.universidadEstudiante);
      }
    }
  });
});
