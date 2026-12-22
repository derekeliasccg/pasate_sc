// El repositorio en memoria replica las condiciones de la transacción de DynamoDB
// (ver `test/dynamo.integracion.test.ts`, que prueba los mismos casos contra DynamoDB Local).
import { describe, expect, it } from 'vitest';
import type { CuentaAutorizada, Evento } from '@pasate/core';
import { RepositorioMemoria } from './memoria';

const AHORA = new Date('2026-12-21T15:00:00.000Z');
let n = 0;

function nuevoEvento(cambios: Partial<Evento> = {}): Evento {
  return {
    id: `ev-${++n}`,
    titulo: 'Taller en memoria',
    descripcion: 'Evento de prueba del repositorio en memoria.',
    facilitador: { nombre: 'Facilitador Demo', resena: '' },
    inicio: new Date('2026-12-22T15:00:00.000Z'),
    fin: new Date('2026-12-22T17:00:00.000Z'),
    modalidad: 'PRESENCIAL',
    sede: { campus: 'Campus Demo', lugar: 'Aula 1' },
    instrucciones: 'Presentar la reserva en la entrada.',
    aforo: 3,
    politica: 'PUBLICO_GENERAL',
    invitadas: [],
    cupoExterno: 1,
    clubId: 'club-espol',
    universidadAnfitriona: 'ESPOL',
    esDemo: true,
    ...cambios,
  };
}

const estudiante = (universidad: CuentaAutorizada['universidad']): CuentaAutorizada => ({
  sub: `sub-${universidad}-${++n}`,
  universidad,
  rol: 'ESTUDIANTE',
});

describe('RepositorioMemoria', () => {
  it('R8.13 R9.3 descuenta solo su bolsa y rechaza la duplicada sin cambios', async () => {
    const repo = new RepositorioMemoria();
    const e = nuevoEvento();
    await repo.crearEvento(e);
    const est = estudiante('UG');

    expect((await repo.reservar(e, est, 'EXTERNA', AHORA)).ok).toBe(true);
    expect(await repo.reservar(e, est, 'EXTERNA', AHORA)).toEqual({ ok: false, causa: 'DUPLICADA' });
    expect(await repo.obtenerEvento(e.id)).toMatchObject({ reservasInternas: 0, reservasExternas: 1 });
    expect(await repo.obtenerReserva(e.id, est.sub)).toMatchObject({ sub: est.sub, tipo: 'EXTERNA' });
    expect(await repo.listarIdsEventosReservados(est.sub)).toEqual([e.id]);
  });

  it('R9.1 R9.5 bolsa llena, evento iniciado o inexistente dan CONDICION_EVENTO sin cambios', async () => {
    const repo = new RepositorioMemoria();
    const e = nuevoEvento();
    await repo.crearEvento(e);
    expect((await repo.reservar(e, estudiante('UG'), 'EXTERNA', AHORA)).ok).toBe(true);

    const tarde = estudiante('UCSG');
    expect(await repo.reservar(e, tarde, 'EXTERNA', AHORA)).toEqual({ ok: false, causa: 'CONDICION_EVENTO' });
    expect(await repo.reservar(e, estudiante('ESPOL'), 'INTERNA', e.inicio)).toEqual({ ok: false, causa: 'CONDICION_EVENTO' });
    expect(await repo.reservar(nuevoEvento(), estudiante('UG'), 'EXTERNA', AHORA)).toEqual({ ok: false, causa: 'CONDICION_EVENTO' });
    expect(await repo.obtenerReserva(e.id, tarde.sub)).toBeNull();
    expect(await repo.obtenerEvento(e.id)).toMatchObject({ reservasInternas: 0, reservasExternas: 1 });
    expect(repo.reservas.size).toBe(1);
  });

  it('R9.5 el gancho CONFLICTO cancela la transacción sin cambios', async () => {
    const repo = new RepositorioMemoria();
    const e = nuevoEvento();
    await repo.crearEvento(e);
    repo.antesDeReservar = () => 'CONFLICTO';
    expect(await repo.reservar(e, estudiante('UG'), 'EXTERNA', AHORA)).toEqual({ ok: false, causa: 'CONFLICTO' });
    expect(repo.reservas.size).toBe(0);
    expect(await repo.obtenerEvento(e.id)).toMatchObject({ reservasExternas: 0 });
  });

  it('R10.2 listarReservasDeEstudiante y obtenerEventos replican GSI2 y BatchGetItem', async () => {
    const repo = new RepositorioMemoria();
    const tarde = nuevoEvento({ inicio: new Date('2026-12-28T15:00:00.000Z'), fin: new Date('2026-12-28T17:00:00.000Z') });
    const temprano = nuevoEvento();
    await repo.crearEvento(tarde);
    await repo.crearEvento(temprano);
    const est = estudiante('UG');
    const otro = estudiante('UCSG');
    expect((await repo.reservar(tarde, est, 'EXTERNA', AHORA)).ok).toBe(true);
    expect((await repo.reservar(temprano, est, 'EXTERNA', AHORA)).ok).toBe(true);
    expect((await repo.reservar(tarde, otro, 'EXTERNA', AHORA)).ok).toBe(false);

    expect((await repo.listarReservasDeEstudiante(est.sub)).map((r) => r.eventoId)).toEqual([temprano.id, tarde.id]);
    expect(await repo.listarReservasDeEstudiante(otro.sub)).toEqual([]);
    const leidos = await repo.obtenerEventos([tarde.id, tarde.id, 'no-existe', temprano.id]);
    expect(leidos.map((e) => e.id)).toEqual([tarde.id, temprano.id]);
  });

  it('R11.1 R11.5 R11.6 R11.8 eventos del club, reservas del evento y marca de asistencia replican DynamoDB', async () => {
    const repo = new RepositorioMemoria();
    const tarde = nuevoEvento({ inicio: new Date('2026-12-28T15:00:00.000Z'), fin: new Date('2026-12-28T17:00:00.000Z'), cupoExterno: 2 });
    const temprano = nuevoEvento({ cupoExterno: 2 });
    const ajeno = nuevoEvento({ clubId: 'club-ug', universidadAnfitriona: 'UG' });
    for (const e of [tarde, ajeno, temprano]) await repo.crearEvento(e);
    expect((await repo.listarEventosDeClub('club-espol')).map((e) => e.id)).toEqual([temprano.id, tarde.id]);
    expect(await repo.listarEventosDeClub('club-nadie')).toEqual([]);

    const [a, b] = [estudiante('UG'), estudiante('UCSG')];
    for (const est of [b, a]) expect((await repo.reservar(tarde, est, 'EXTERNA', AHORA)).ok).toBe(true);
    expect((await repo.reservar(temprano, a, 'EXTERNA', AHORA)).ok).toBe(true);
    expect((await repo.listarReservasDeEvento(tarde.id)).map((r) => r.sub)).toEqual([a.sub, b.sub].sort());

    const marca = new Date('2026-12-28T15:30:00.000Z');
    expect(await repo.marcarAsistencia(tarde.id, a.sub, marca)).toEqual({ estado: 'MARCADA', asistenciaEn: marca });
    expect(await repo.marcarAsistencia(tarde.id, a.sub, new Date('2026-12-28T16:00:00.000Z'))).toEqual({ estado: 'YA_MARCADA', asistenciaEn: marca });
    expect(await repo.obtenerReserva(tarde.id, a.sub)).toMatchObject({ asistenciaEn: marca });
    expect(await repo.obtenerReserva(temprano.id, a.sub)).not.toHaveProperty('asistenciaEn');
    expect(await repo.marcarAsistencia(ajeno.id, a.sub, marca)).toEqual({ estado: 'NO_EXISTE' });
    expect(await repo.obtenerReserva(ajeno.id, a.sub)).toBeNull();

    repo.cuentas.set('sub-1', { sub: 'sub-1', universidad: 'UG', rol: 'ESTUDIANTE', correo: 'uno@ug.demo.test', nombre: 'Uno', apellido: 'Demo', intereses: [], esDemo: true, creadoPorRegistro: false });
    expect((await repo.obtenerCuentas(['sub-1', 'sub-1', 'sub-nadie'])).map((c) => c.sub)).toEqual(['sub-1']);
  });

  it('R9.4 los valores devueltos son copias: modificarlos no cambia el estado guardado', async () => {
    const repo = new RepositorioMemoria();
    const e = nuevoEvento();
    await repo.crearEvento(e);
    const leido = await repo.obtenerEvento(e.id);
    leido!.reservasExternas = 99;
    leido!.invitadas.push('UG');
    expect(await repo.obtenerEvento(e.id)).toMatchObject({ reservasExternas: 0, invitadas: [] });
    await expect(repo.crearEvento(e)).rejects.toMatchObject({ name: 'ConditionalCheckFailedException' });
  });
});
