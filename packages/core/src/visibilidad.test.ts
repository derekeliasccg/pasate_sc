import { describe, expect, it } from 'vitest';
import type { CuentaAutorizada } from './tipos';
import { puedeVerEnlace } from './visibilidad';

const evento = { clubId: 'club-espol' };
const estUg: CuentaAutorizada = { sub: 'est-ug', universidad: 'UG', rol: 'ESTUDIANTE' };
const orgAnfitrion: CuentaAutorizada = { sub: 'org-espol', universidad: 'ESPOL', rol: 'ORGANIZADOR', clubId: 'club-espol' };
const orgAjeno: CuentaAutorizada = { sub: 'org-ug', universidad: 'UG', rol: 'ORGANIZADOR', clubId: 'club-ug' };

describe('puedeVerEnlace', () => {
  it('R7.10 un estudiante sin Reserva no ve el Enlace_Acceso', () => {
    expect(puedeVerEnlace(estUg, evento, false)).toBe(false);
  });

  it('R7.10 un estudiante con Reserva ve el Enlace_Acceso', () => {
    expect(puedeVerEnlace(estUg, evento, true)).toBe(true);
  });

  it('R7.10 el Organizador_Anfitrion ve el Enlace_Acceso sin Reserva', () => {
    expect(puedeVerEnlace(orgAnfitrion, evento, false)).toBe(true);
  });

  it('R7.10 un organizador de otro club no ve el Enlace_Acceso', () => {
    expect(puedeVerEnlace(orgAjeno, evento, false)).toBe(false);
  });

  it('R7.10 un estudiante con el mismo clubId que el evento no lo ve sin Reserva', () => {
    expect(puedeVerEnlace({ ...estUg, clubId: 'club-espol' }, evento, false)).toBe(false);
  });

  it('R7.10 un organizador sin club no lo ve', () => {
    const sinClub: CuentaAutorizada = { sub: 'org-sin-club', universidad: 'ESPOL', rol: 'ORGANIZADOR' };
    expect(puedeVerEnlace(sinClub, evento, false)).toBe(false);
  });
});
