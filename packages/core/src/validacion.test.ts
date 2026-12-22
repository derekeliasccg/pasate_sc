import { describe, expect, it } from 'vitest';
import {
  EsquemaEventoNuevo,
  MENSAJES_REGISTRO,
  aErroresDeCampo,
  esUrlHttps,
  normalizarUrlHttps,
  validarCambiosPerfil,
  validarEventoNuevo,
  validarRegistro,
  type EntradaEventoNuevo,
} from './validacion';

// Lunes 21 de diciembre de 2026, 12:00 en Guayaquil.
const AHORA = new Date('2026-12-21T17:00:00Z');

function base(cambios: Record<string, unknown> = {}): Record<string, unknown> {
  const valido: EntradaEventoNuevo = {
    titulo: 'Taller de CDK',
    descripcion: 'Infraestructura como código con AWS CDK en TypeScript.',
    facilitador: { nombre: 'Ana Demo', resena: 'Instructora ficticia.' },
    fecha: '2026-12-22',
    horaInicio: '10:00',
    horaFin: '12:00',
    modalidad: 'PRESENCIAL',
    sede: { campus: 'Campus Demo', lugar: 'Aula 101' },
    instrucciones: 'Entrar por la puerta principal con tu cédula.',
    aforo: 30,
    politica: 'INVITADAS',
    invitadas: ['UG'],
    cupoExterno: 10,
  };
  return { ...valido, ...cambios };
}

function camposDe(datos: unknown): string[] {
  const r = validarEventoNuevo(datos, 'ESPOL', AHORA);
  return r.ok ? [] : r.campos.map((c) => c.campo);
}

describe('validarEventoNuevo', () => {
  it('R6.1 acepta un evento válido y lo normaliza en hora de Guayaquil', () => {
    const r = validarEventoNuevo(base(), 'ESPOL', AHORA);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.datos.inicio.toISOString()).toBe('2026-12-22T15:00:00.000Z');
    expect(r.datos.fin.toISOString()).toBe('2026-12-22T17:00:00.000Z');
    expect(r.datos.universidadAnfitriona).toBe('ESPOL');
    expect(r.datos.sede).toEqual({ campus: 'Campus Demo', lugar: 'Aula 101' });
    expect(r.datos).not.toHaveProperty('enlaceAcceso');
  });

  it('R6.1 descarta claves desconocidas como universidad o clubId (.strip)', () => {
    const r = validarEventoNuevo(base({ universidadAnfitriona: 'UG', clubId: 'otro', rol: 'ORGANIZADOR' }), 'ESPOL', AHORA);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.datos.universidadAnfitriona).toBe('ESPOL');
    expect(r.datos).not.toHaveProperty('clubId');
    expect(r.datos).not.toHaveProperty('rol');
  });

  it('R6.3 título vacío, corto o largo', () => {
    expect(camposDe(base({ titulo: '' }))).toEqual(['titulo']);
    expect(camposDe(base({ titulo: '  ab  ' }))).toEqual(['titulo']);
    expect(camposDe(base({ titulo: 'x'.repeat(121) }))).toEqual(['titulo']);
    expect(camposDe(base({ titulo: 'x'.repeat(120) }))).toEqual([]);
  });

  it('R6.4 descripción fuera de 10 a 2000 caracteres', () => {
    expect(camposDe(base({ descripcion: 'corta' }))).toEqual(['descripcion']);
    expect(camposDe(base({ descripcion: 'x'.repeat(2001) }))).toEqual(['descripcion']);
  });

  it('R6.5 nombre del facilitador fuera de 2 a 80 o reseña mayor a 280', () => {
    expect(camposDe(base({ facilitador: { nombre: 'A', resena: '' } }))).toEqual(['facilitador']);
    expect(camposDe(base({ facilitador: { nombre: 'x'.repeat(81) } }))).toEqual(['facilitador']);
    expect(camposDe(base({ facilitador: { nombre: 'Ana', resena: 'x'.repeat(281) } }))).toEqual(['facilitador']);
    expect(camposDe(base({ facilitador: { nombre: 'Ana' } }))).toEqual([]);
  });

  it('R6.6 el inicio debe ser posterior al momento de la solicitud', () => {
    expect(camposDe(base({ fecha: '2026-12-21', horaInicio: '12:00', horaFin: '13:00' }))).toEqual(['inicio']);
    expect(camposDe(base({ fecha: '2026-12-20' }))).toEqual(['inicio']);
    expect(camposDe(base({ fecha: '2026-12-21', horaInicio: '12:01', horaFin: '13:00' }))).toEqual([]);
  });

  it('R6.6 fecha u hora de inicio con formato inválido señalan el campo inicio', () => {
    expect(camposDe(base({ fecha: '2026-02-30' }))).toEqual(['inicio']);
    expect(camposDe(base({ horaInicio: '9:00' }))).toEqual(['inicio']);
  });

  it('R6.7 la hora de fin debe ser posterior al inicio', () => {
    expect(camposDe(base({ horaFin: '10:00' }))).toEqual(['fin']);
    expect(camposDe(base({ horaFin: '09:00' }))).toEqual(['fin']);
    expect(camposDe(base({ horaFin: '25:00' }))).toEqual(['fin']);
  });

  it('R6.9 presencial o híbrido sin lugar de la sede', () => {
    expect(camposDe(base({ sede: undefined }))).toEqual(['sede']);
    expect(camposDe(base({ sede: { campus: 'Campus Demo', lugar: '  ' } }))).toEqual(['sede']);
    expect(camposDe(base({ modalidad: 'HIBRIDA', sede: undefined, enlaceAcceso: 'https://meet.demo.test/x' }))).toEqual([
      'sede',
    ]);
  });

  it('R6.10 virtual o híbrido sin enlace https válido', () => {
    expect(camposDe(base({ modalidad: 'VIRTUAL', sede: undefined }))).toEqual(['enlaceAcceso']);
    expect(camposDe(base({ modalidad: 'VIRTUAL', enlaceAcceso: 'http://meet.demo.test/x' }))).toEqual(['enlaceAcceso']);
    expect(camposDe(base({ modalidad: 'HIBRIDA', enlaceAcceso: 'no es url' }))).toEqual(['enlaceAcceso']);
    const r = validarEventoNuevo(base({ modalidad: 'VIRTUAL', enlaceAcceso: 'https://meet.demo.test/x' }), 'ESPOL', AHORA);
    expect(r.ok && r.datos.enlaceAcceso).toBe('https://meet.demo.test/x');
    expect(r.ok && r.datos.sede).toBeUndefined();
  });

  it('R6.10 exige el prefijo literal https:// (rechaza https:meet.demo.test/sala)', () => {
    expect(camposDe(base({ modalidad: 'VIRTUAL', sede: undefined, enlaceAcceso: 'https:meet.demo.test/sala' }))).toEqual([
      'enlaceAcceso',
    ]);
    expect(camposDe(base({ modalidad: 'VIRTUAL', sede: undefined, enlaceAcceso: 'https:/meet.demo.test/sala' }))).toEqual([
      'enlaceAcceso',
    ]);
    expect(esUrlHttps('https:meet.demo.test/sala')).toBe(false);
    expect(esUrlHttps('https://')).toBe(false);
    expect(esUrlHttps('https://meet.example.com/x')).toBe(true);
  });

  it('R6.10 guarda la URL absoluta normalizada y su destino conserva el host de la reunión', () => {
    const r = validarEventoNuevo(
      base({ modalidad: 'VIRTUAL', sede: undefined, enlaceAcceso: 'HTTPS://Meet.Example.com/x' }),
      'ESPOL',
      AHORA,
    );
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.datos.enlaceAcceso).toBe('https://meet.example.com/x');
    expect(normalizarUrlHttps('https://meet.example.com/x')).toBe('https://meet.example.com/x');
    // Resuelto como enlace dentro de una página HTTPS de Pásate, sigue apuntando a la reunión.
    const destino = new URL(r.datos.enlaceAcceso as string, 'https://pasate.example/eventos/1');
    expect(destino.host).toBe('meet.example.com');
    expect(destino.href).toBe('https://meet.example.com/x');
  });

  it('R6.11 aforo fuera de 1 a 500 o no entero', () => {
    expect(camposDe(base({ aforo: 0, cupoExterno: 0, politica: 'SOLO_PROPIA', invitadas: [] }))).toEqual(['aforo']);
    expect(camposDe(base({ aforo: 501 }))).toEqual(['aforo']);
    expect(camposDe(base({ aforo: 10.5 }))).toEqual(['aforo']);
    expect(camposDe(base({ aforo: 500 }))).toEqual([]);
  });

  it('R6.12 Solo_Propia exige cupo externo 0', () => {
    expect(camposDe(base({ politica: 'SOLO_PROPIA', cupoExterno: 1 }))).toEqual(['cupoExterno']);
    expect(camposDe(base({ politica: 'SOLO_PROPIA', cupoExterno: 0, instrucciones: '' }))).toEqual([]);
  });

  it('R6.13 Invitadas o Publico_General exigen cupo externo entre 1 y el aforo', () => {
    expect(camposDe(base({ cupoExterno: 0 }))).toEqual(['cupoExterno']);
    expect(camposDe(base({ cupoExterno: 31 }))).toEqual(['cupoExterno']);
    expect(camposDe(base({ politica: 'PUBLICO_GENERAL', cupoExterno: 1.5 }))).toEqual(['cupoExterno']);
    expect(camposDe(base({ politica: 'PUBLICO_GENERAL', cupoExterno: 30 }))).toEqual([]);
  });

  it('R6.14 invitadas vacías, con la anfitriona o con un valor que no es Universidad', () => {
    expect(camposDe(base({ invitadas: [] }))).toEqual(['invitadas']);
    expect(camposDe(base({ invitadas: ['UG', 'ESPOL'] }))).toEqual(['invitadas']);
    expect(camposDe(base({ invitadas: ['UG', 'PUCE'] }))).toEqual(['invitadas']);
  });

  it('R6.14 las invitadas solo se conservan con la política Invitadas', () => {
    const r = validarEventoNuevo(base({ politica: 'PUBLICO_GENERAL', invitadas: ['UG'] }), 'ESPOL', AHORA);
    expect(r.ok && r.datos.invitadas).toEqual([]);
  });

  it('R6.15 Invitadas o Publico_General exigen instrucciones para visitantes', () => {
    expect(camposDe(base({ instrucciones: '   ' }))).toEqual(['instrucciones']);
    expect(camposDe(base({ politica: 'PUBLICO_GENERAL', instrucciones: undefined }))).toEqual(['instrucciones']);
  });

  it('R6.16 instrucciones de más de 1000 caracteres', () => {
    expect(camposDe(base({ instrucciones: 'x'.repeat(1001) }))).toEqual(['instrucciones']);
    expect(camposDe(base({ instrucciones: 'x'.repeat(1000) }))).toEqual([]);
  });

  it('R6.17 devuelve un error por cada campo inválido, con mensaje en español', () => {
    const r = validarEventoNuevo(base({ titulo: 'ab', descripcion: 'corta', aforo: 600 }), 'ESPOL', AHORA);
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.campos.map((c) => c.campo).sort()).toEqual(['aforo', 'descripcion', 'titulo']);
    for (const c of r.campos) expect(c.mensaje.length).toBeGreaterThan(0);
  });

  it('R6.17 un cuerpo que no es objeto se rechaza sin lanzar', () => {
    expect(validarEventoNuevo(null, 'ESPOL', AHORA).ok).toBe(false);
    expect(validarEventoNuevo('texto', 'ESPOL', AHORA).ok).toBe(false);
  });
});

describe('aErroresDeCampo', () => {
  it('R20.2 usa el primer segmento de la ruta y deja un error por campo', () => {
    const r = EsquemaEventoNuevo.safeParse(base({ titulo: '', facilitador: { nombre: '', resena: 'x'.repeat(300) } }));
    expect(r.success).toBe(false);
    if (r.success) return;
    const campos = aErroresDeCampo(r.error);
    expect(campos.map((c) => c.campo)).toEqual(['titulo', 'facilitador']);
  });
});

describe('EsquemaRegistro', () => {
  const valido = {
    correo: '  Nueva.Persona@UG.demo.test ',
    contrasena: 'claveprueba1',
    nombre: ' Ana ',
    apellido: 'Ficticia',
    carrera: 'Ingeniería en Datos',
    semestre: 3,
  };
  const campos = (cambios: Record<string, unknown>) => {
    const r = validarRegistro({ ...valido, ...cambios });
    return r.ok ? [] : r.campos;
  };

  it('R2.8 acepta un registro válido, recorta textos y descarta universidad y rol', () => {
    const r = validarRegistro({ ...valido, universidad: 'ESPOL', rol: 'ORGANIZADOR', clubId: 'club-x' });
    expect(r).toEqual({
      ok: true,
      datos: { correo: 'Nueva.Persona@UG.demo.test', contrasena: 'claveprueba1', nombre: 'Ana', apellido: 'Ficticia', carrera: 'Ingeniería en Datos', semestre: 3 },
    });
  });

  it.each([
    ['nombre', ''],
    ['nombre', '   '],
    ['nombre', 'n'.repeat(61)],
    ['apellido', ''],
    ['apellido', 'a'.repeat(61)],
    ['carrera', 'X'],
    ['carrera', 'c'.repeat(81)],
    ['semestre', 0],
    ['semestre', 13],
    ['semestre', 2.5],
    ['semestre', '3'],
    ['semestre', Number.NaN],
    ['correo', ''],
    ['correo', `${'a'.repeat(250)}@ug.demo.test`],
  ])('R2.8 %s inválido (%j) da un error solo en ese campo', (campo, valor) => {
    const r = campos({ [campo]: valor });
    expect(r.map((c) => c.campo)).toEqual([campo]);
    expect(r[0]!.mensaje.length).toBeGreaterThan(0);
  });

  it('R2.8 acepta los límites: nombre de 1 y 60, carrera de 2 y 80, semestre 1 y 12', () => {
    for (const cambios of [
      { nombre: 'N', apellido: 'A', carrera: 'CC', semestre: 1 },
      { nombre: 'n'.repeat(60), apellido: 'a'.repeat(60), carrera: 'c'.repeat(80), semestre: 12 },
    ]) {
      expect(validarRegistro({ ...valido, ...cambios }).ok).toBe(true);
    }
  });

  it.each([
    ['corta1abc', MENSAJES_REGISTRO.contrasenaMin],
    ['SINMINUSCULA1', MENSAJES_REGISTRO.contrasenaMinuscula],
    ['sinnumeroalguno', MENSAJES_REGISTRO.contrasenaNumero],
    ['con espacio1a', MENSAJES_REGISTRO.contrasenaEspacios],
    [`a1${'x'.repeat(255)}`, MENSAJES_REGISTRO.contrasenaMax],
  ])('R2.7 contraseña %j se rechaza en el campo contrasena', (contrasena, mensaje) => {
    expect(campos({ contrasena })).toEqual([{ campo: 'contrasena', mensaje }]);
  });

  it('R2.7 acepta una contraseña de 10 y otra de 256 caracteres con minúscula y número', () => {
    expect(validarRegistro({ ...valido, contrasena: 'abcdefghi1' }).ok).toBe(true);
    expect(validarRegistro({ ...valido, contrasena: `a1${'X'.repeat(254)}` }).ok).toBe(true);
  });

  it('R2.8 marca a la vez cada campo inválido', () => {
    expect(campos({ nombre: '', carrera: 'X', semestre: 20 }).map((c) => c.campo)).toEqual(['nombre', 'carrera', 'semestre']);
  });
});

describe('Cambios del perfil', () => {
  it('R3.5 R3.6 el estudiante puede cambiar carrera y semestre; correo, universidad, rol y club se descartan', () => {
    const r = validarCambiosPerfil(
      { carrera: ' Arquitectura ', semestre: 7, correo: 'otro@espol.demo.test', universidad: 'ESPOL', rol: 'ORGANIZADOR', clubId: 'c' },
      'ESTUDIANTE',
    );
    expect(r).toEqual({ ok: true, datos: { carrera: 'Arquitectura', semestre: 7 } });
    expect(validarCambiosPerfil({}, 'ESTUDIANTE')).toEqual({ ok: true, datos: {} });
  });

  it('R3.7 carrera o semestre fuera de rango se rechazan en su campo', () => {
    const r = validarCambiosPerfil({ carrera: 'X', semestre: 13 }, 'ESTUDIANTE');
    expect(r.ok ? [] : r.campos.map((c) => c.campo)).toEqual(['carrera', 'semestre']);
  });

  it('R3.3 R3.6 el organizador solo cambia nombre y apellido: los campos de estudiante y de identidad se descartan', () => {
    expect(
      validarCambiosPerfil(
        {
          nombre: ' Mateo ',
          apellido: 'Ficticio',
          carrera: 'Arquitectura',
          semestre: 2,
          intereses: ['robótica'],
          presentacion: 'Hola',
          rol: 'ESTUDIANTE',
          clubId: 'otro',
        },
        'ORGANIZADOR',
      ),
    ).toEqual({ ok: true, datos: { nombre: 'Mateo', apellido: 'Ficticio' } });
    expect(validarCambiosPerfil({ carrera: 'X', semestre: 99 }, 'ORGANIZADOR')).toEqual({ ok: true, datos: {} });
  });

  it('R3.2 R3.5 el estudiante cambia nombre, apellido, intereses y presentación, recortados', () => {
    const r = validarCambiosPerfil(
      { nombre: ' Ana ', apellido: 'Ficticia', intereses: [' robótica ', 'IA'], presentacion: '  Me gusta construir cosas.  ' },
      'ESTUDIANTE',
    );
    expect(r).toEqual({
      ok: true,
      datos: { nombre: 'Ana', apellido: 'Ficticia', intereses: ['robótica', 'IA'], presentacion: 'Me gusta construir cosas.' },
    });
    expect(validarCambiosPerfil({ intereses: [], presentacion: '' }, 'ESTUDIANTE')).toEqual({ ok: true, datos: { intereses: [], presentacion: '' } });
  });

  it('R3.7 límites de intereses: hasta 5 elementos de 1 a 30 caracteres, sin repetir', () => {
    const campos = (datos: unknown) => {
      const r = validarCambiosPerfil(datos, 'ESTUDIANTE');
      return r.ok ? [] : r.campos.map((c) => c.campo);
    };
    expect(campos({ intereses: ['a', 'b', 'c', 'd', 'e'] })).toEqual([]);
    expect(campos({ intereses: ['a', 'b', 'c', 'd', 'e', 'f'] })).toEqual(['intereses']);
    expect(campos({ intereses: ['x'.repeat(30)] })).toEqual([]);
    expect(campos({ intereses: ['x'.repeat(31)] })).toEqual(['intereses']);
    expect(campos({ intereses: ['   '] })).toEqual(['intereses']);
    expect(campos({ intereses: ['Robótica', ' robótica'] })).toEqual(['intereses']);
    expect(campos({ intereses: 'robótica' })).toEqual(['intereses']);
    expect(campos({ intereses: [3] })).toEqual(['intereses']);
  });

  it('R3.7 la presentación admite 280 caracteres y rechaza 281 en su campo', () => {
    expect(validarCambiosPerfil({ presentacion: 'p'.repeat(280) }, 'ESTUDIANTE').ok).toBe(true);
    const r = validarCambiosPerfil({ presentacion: 'p'.repeat(281), nombre: '' }, 'ESTUDIANTE');
    expect(r.ok ? [] : r.campos.map((c) => c.campo)).toEqual(['nombre', 'presentacion']);
  });
});
