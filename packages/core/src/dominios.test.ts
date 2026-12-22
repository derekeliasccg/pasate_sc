import { describe, expect, it } from 'vitest';
import {
  CORREOS_CUENTAS_DEMO,
  DOMINIOS_PERMITIDOS,
  esCorreoDemoReservado,
  interpretarTopeRegistros,
  MENSAJE_CORREO_RESERVADO,
  MENSAJE_DOMINIO_NO_PERMITIDO,
  MENSAJE_TOPE_REGISTROS,
  registroDesdeAutoRegistro,
  TOPE_REGISTROS_POR_DEFECTO,
  universidadDeCorreo,
  validarAutoRegistro,
  validarCorreoAutoRegistro,
} from './dominios';
import { ErrorPasate } from './errores';

describe('universidadDeCorreo', () => {
  it('R2.2 los Dominios_Permitidos son exactamente los tres dominios demo', () => {
    expect(DOMINIOS_PERMITIDOS).toEqual({ 'espol.demo.test': 'ESPOL', 'ug.demo.test': 'UG', 'ucsg.demo.test': 'UCSG' });
    expect(Object.isFrozen(DOMINIOS_PERMITIDOS)).toBe(true);
  });

  it.each([
    ['ana@espol.demo.test', 'ESPOL'],
    ['luis@ug.demo.test', 'UG'],
    ['maria@ucsg.demo.test', 'UCSG'],
    ['  Ana.Perez@ESPOL.Demo.Test  ', 'ESPOL'],
    ['LUIS@UG.DEMO.TEST', 'UG'],
  ])('R2.5 %s → %s (sin distinguir mayúsculas ni espacios en los extremos)', (correo, universidad) => {
    expect(universidadDeCorreo(correo)).toBe(universidad);
  });

  it.each([
    'ana@a.espol.demo.test', // subdominio
    'ana@espol.demo.test.evil', // sufijo
    'ana@xespol.demo.test',
    'ana@espol.demo',
    'ana@espol.edu.ec', // dominio institucional real
    'anaespol.demo.test', // sin @
    'ana@espol.demo.test@ug.demo.test', // varias @
    'a@b@espol.demo.test',
    '@espol.demo.test', // parte local vacía
    'ana@',
    '',
    '   ',
    'ana perez@espol.demo.test', // espacio interno
    'ana\u0000@espol.demo.test', // carácter de control
    'ana@constructor',
    'ana@__proto__',
  ])('R2.2 rechaza %j', (correo) => {
    expect(universidadDeCorreo(correo)).toBeNull();
  });
});

describe('validarAutoRegistro', () => {
  it('R2.2 rechaza un dominio no permitido antes que el tope', () => {
    expect(validarAutoRegistro('ana@gmail.com', 999, 300)).toEqual({
      ok: false,
      codigo: 'DOMINIO_NO_PERMITIDO',
      mensaje: MENSAJE_DOMINIO_NO_PERMITIDO,
    });
    expect(MENSAJE_DOMINIO_NO_PERMITIDO).toBe('Usa un correo @espol.demo.test, @ug.demo.test o @ucsg.demo.test.');
  });

  it('R2.11 rechaza el correo de una Cuenta_Demo con CORREO_RESERVADO, sin importar mayúsculas ni bordes', () => {
    for (const correo of Object.values(CORREOS_CUENTAS_DEMO)) {
      expect(validarAutoRegistro(`  ${correo.toUpperCase()} `, 0, 300)).toEqual({
        ok: false,
        codigo: 'CORREO_RESERVADO',
        mensaje: MENSAJE_CORREO_RESERVADO,
      });
      expect(validarCorreoAutoRegistro(correo)).toMatchObject({ ok: false, codigo: 'CORREO_RESERVADO' });
    }
    expect(esCorreoDemoReservado('Valeria.Ortiz@ESPOL.demo.test')).toBe(true);
    expect(esCorreoDemoReservado('valeria.ortiz2@espol.demo.test')).toBe(false);
    expect(validarCorreoAutoRegistro('valeria.ortiz2@espol.demo.test')).toEqual({ ok: true, universidad: 'ESPOL' });
  });

  it('R2.13 tope en el límite: contador = tope − 1 admite y contador = tope rechaza', () => {
    expect(validarAutoRegistro('ana@ug.demo.test', 299, 300)).toEqual({ ok: true, universidad: 'UG' });
    expect(validarAutoRegistro('ana@ug.demo.test', 300, 300)).toEqual({
      ok: false,
      codigo: 'TOPE_REGISTROS',
      mensaje: MENSAJE_TOPE_REGISTROS,
    });
    expect(validarAutoRegistro('ana@ug.demo.test', 301, 300)).toMatchObject({ ok: false, codigo: 'TOPE_REGISTROS' });
  });

  it('R2.13 tope 0 rechaza siempre; un tope inválido falla cerrado', () => {
    expect(validarAutoRegistro('ana@ug.demo.test', 0, 0)).toMatchObject({ ok: false, codigo: 'TOPE_REGISTROS' });
    expect(validarAutoRegistro('ana@ug.demo.test', 0, Number.NaN)).toMatchObject({ ok: false, codigo: 'TOPE_REGISTROS' });
    expect(validarAutoRegistro('ana@ug.demo.test', 0, -1)).toMatchObject({ ok: false, codigo: 'TOPE_REGISTROS' });
  });

  it('R2.13 un contador inválido o negativo cuenta como 0', () => {
    expect(validarAutoRegistro('ana@ug.demo.test', Number.NaN, 1)).toEqual({ ok: true, universidad: 'UG' });
    expect(validarAutoRegistro('ana@ug.demo.test', -5, 1)).toEqual({ ok: true, universidad: 'UG' });
  });
});

describe('interpretarTopeRegistros', () => {
  it('R2.13 vacío o ausente usa 300; un entero ≥ 0 se respeta', () => {
    expect(TOPE_REGISTROS_POR_DEFECTO).toBe(300);
    expect(interpretarTopeRegistros(undefined)).toBe(300);
    expect(interpretarTopeRegistros('  ')).toBe(300);
    expect(interpretarTopeRegistros('25')).toBe(25);
    expect(interpretarTopeRegistros('0')).toBe(0);
  });

  it.each(['-1', '1.5', 'abc', '10e3', '99999999999999999999'])('R2.13 rechaza %j', (valor) => {
    expect(() => interpretarTopeRegistros(valor)).toThrow('PASATE_TOPE_REGISTROS');
  });
});

describe('registroDesdeAutoRegistro', () => {
  it('R2.5 R2.11 crea un Registro_Cuenta de ESTUDIANTE con la Universidad del dominio', () => {
    expect(registroDesdeAutoRegistro('sub-1', ' Ana@UCSG.demo.test ', ' Ana ', ' Pérez ')).toEqual({
      sub: 'sub-1',
      universidad: 'UCSG',
      rol: 'ESTUDIANTE',
      correo: 'ana@ucsg.demo.test',
      nombre: 'Ana',
      apellido: 'Pérez',
      intereses: [],
      esDemo: false,
      creadoPorRegistro: true,
    });
  });

  it('R2.11 nunca asigna Club ni Rol ORGANIZADOR', () => {
    const r = registroDesdeAutoRegistro('sub-2', 'luis@espol.demo.test', 'Luis', 'Mora');
    expect(r.rol).toBe('ESTUDIANTE');
    expect(r).not.toHaveProperty('clubId');
  });

  it('R2.2 lanza DOMINIO_NO_PERMITIDO con error en el campo correo', () => {
    let error: unknown;
    try {
      registroDesdeAutoRegistro('sub-3', 'ana@espol.edu.ec', 'Ana', 'Pérez');
    } catch (e) {
      error = e;
    }
    expect(error).toBeInstanceOf(ErrorPasate);
    expect(error).toMatchObject({
      codigo: 'DOMINIO_NO_PERMITIDO',
      estado: 400,
      campos: [{ campo: 'correo', mensaje: MENSAJE_DOMINIO_NO_PERMITIDO }],
    });
  });
});
