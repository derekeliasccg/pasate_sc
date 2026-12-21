import { describe, expect, it } from 'vitest';
import type { Evento, Reserva } from '@pasate/core';
import { eventoAItem, itemAEvento, itemAReserva, reservaAItem } from './items';

const evento: Evento = {
  id: 'ev-1',
  titulo: 'Taller de prueba',
  descripcion: 'Descripción suficientemente larga.',
  facilitador: { nombre: 'Facilitadora Demo', resena: 'Reseña breve.' },
  inicio: new Date('2026-12-22T15:00:00.000Z'),
  fin: new Date('2026-12-22T17:00:00.000Z'),
  modalidad: 'HIBRIDA',
  sede: { campus: 'Campus Demo', lugar: 'Aula 1' },
  enlaceAcceso: 'https://ejemplo.demo.test/sala',
  instrucciones: 'Entrar por la puerta principal.',
  aforo: 10,
  politica: 'INVITADAS',
  invitadas: ['UG'],
  cupoExterno: 3,
  clubId: 'club-espol',
  universidadAnfitriona: 'ESPOL',
  esDemo: true,
};

describe('items de la tabla Pasate', () => {
  it('R9.1 evento → ítem → evento conserva los datos, las fechas y los contadores', () => {
    const item = eventoAItem(evento, { reservasInternas: 2, reservasExternas: 1 });
    expect(item).toMatchObject({
      PK: 'EVENT#ev-1',
      SK: 'META',
      GSI1PK: 'EVENTOS',
      GSI1SK: '2026-12-22T15:00:00.000Z#ev-1',
      GSI2PK: 'CLUB#club-espol',
      GSI2SK: '2026-12-22T15:00:00.000Z#ev-1',
      inicio: '2026-12-22T15:00:00.000Z',
      fin: '2026-12-22T17:00:00.000Z',
    });
    expect(itemAEvento(item)).toEqual({ ...evento, reservasInternas: 2, reservasExternas: 1 });
  });

  it('R9.1 un evento nuevo empieza con ambos contadores en cero', () => {
    const item = eventoAItem(evento);
    expect(item.reservasInternas).toBe(0);
    expect(item.reservasExternas).toBe(0);
  });

  it('R8.13 la reserva se indexa por estudiante e inicio del evento', () => {
    const reserva: Reserva = {
      eventoId: 'ev-1',
      sub: 'sub-ug',
      universidadEstudiante: 'UG',
      universidadAnfitriona: 'ESPOL',
      tipo: 'EXTERNA',
      creadaEn: new Date('2026-12-21T15:00:00.000Z'),
      esDemo: false,
    };
    expect(reservaAItem(reserva, evento.inicio)).toEqual({
      PK: 'EVENT#ev-1',
      SK: 'RES#sub-ug',
      GSI2PK: 'USER#sub-ug',
      GSI2SK: '2026-12-22T15:00:00.000Z#ev-1',
      entidad: 'RESERVA',
      eventoId: 'ev-1',
      sub: 'sub-ug',
      universidadEstudiante: 'UG',
      universidadAnfitriona: 'ESPOL',
      tipo: 'EXTERNA',
      creadaEn: '2026-12-21T15:00:00.000Z',
      esDemo: false,
    });
  });

  it('R8.6 reserva → ítem → reserva conserva los datos y la asistencia', () => {
    const reserva: Reserva = {
      eventoId: 'ev-1',
      sub: 'sub-ug',
      universidadEstudiante: 'UG',
      universidadAnfitriona: 'ESPOL',
      tipo: 'EXTERNA',
      creadaEn: new Date('2026-12-21T15:00:00.000Z'),
      asistenciaEn: new Date('2026-12-22T15:10:00.000Z'),
      esDemo: false,
    };
    expect(itemAReserva(reservaAItem(reserva, evento.inicio))).toEqual(reserva);
  });
});
