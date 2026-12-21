import { describe, expect, it } from 'vitest';
import { esUniversidad, filtrarCatalogo } from './catalogo';
import type { Universidad } from './tipos';

const AHORA = new Date('2026-12-21T15:00:00.000Z');
const HORA_MS = 60 * 60 * 1000;

function ev(id: string, inicioH: number, finH: number, universidadAnfitriona: Universidad = 'ESPOL') {
  return {
    id,
    inicio: new Date(AHORA.getTime() + inicioH * HORA_MS),
    fin: new Date(AHORA.getTime() + finH * HORA_MS),
    universidadAnfitriona,
  };
}

const ids = (lista: { id: string }[]) => lista.map((e) => e.id);

describe('filtrarCatalogo', () => {
  it('R7.2 excluye los eventos terminados e incluye los que están en curso', () => {
    const lista = [ev('terminado', -5, -3), ev('en-curso', -1, 1), ev('futuro', 24, 26)];
    expect(ids(filtrarCatalogo(lista, AHORA))).toEqual(['en-curso', 'futuro']);
  });

  it('R7.2 un evento cuyo fin es exactamente ahora ya no aparece', () => {
    const lista = [ev('borde', -2, 0), ev('un-ms-despues', -2, 0)];
    lista[1]!.fin = new Date(AHORA.getTime() + 1);
    expect(ids(filtrarCatalogo(lista, AHORA))).toEqual(['un-ms-despues']);
  });

  it('R7.4 con filtro devuelve solo los eventos de esa Universidad_Anfitriona', () => {
    const lista = [ev('espol', 1, 2, 'ESPOL'), ev('ug', 2, 3, 'UG'), ev('ucsg', 3, 4, 'UCSG'), ev('ug-pasado', -3, -2, 'UG')];
    expect(ids(filtrarCatalogo(lista, AHORA, 'UG'))).toEqual(['ug']);
    expect(ids(filtrarCatalogo(lista, AHORA))).toEqual(['espol', 'ug', 'ucsg']);
  });

  it('R7.2 ordena por inicio ascendente con desempate por id, sin modificar la lista recibida', () => {
    const lista = [ev('c', 5, 6), ev('b', 1, 2), ev('a', 5, 7), ev('d', 3, 4)];
    const copia = [...lista];
    expect(ids(filtrarCatalogo(lista, AHORA))).toEqual(['b', 'd', 'a', 'c']);
    expect(lista).toEqual(copia);
  });
});

describe('esUniversidad', () => {
  it('R7.4 acepta solo ESPOL, UG y UCSG exactos', () => {
    expect(['ESPOL', 'UG', 'UCSG'].every(esUniversidad)).toBe(true);
    for (const v of ['espol', ' UG', 'MIT', '', null, undefined, 1]) expect(esUniversidad(v)).toBe(false);
  });
});
