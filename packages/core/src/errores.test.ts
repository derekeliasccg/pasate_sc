import { describe, expect, it } from 'vitest';
import * as z from 'zod';
import { ErrorPasate, MENSAJE_ERROR_INTERNO, aRespuestaError, errorDeValidacion } from './errores';

const ID = 'sol-123';

describe('aRespuestaError', () => {
  it('R20.1 un ErrorPasate conserva su estado, código y mensaje e incluye idSolicitud', () => {
    const r = aRespuestaError(new ErrorPasate('PROHIBIDO', 403, 'No tienes permiso para esta acción.'), ID);
    expect(r).toEqual({
      estado: 403,
      cuerpo: { codigo: 'PROHIBIDO', mensaje: 'No tienes permiso para esta acción.', idSolicitud: ID },
    });
  });

  it('R20.2 un error de validación incluye la lista campos', () => {
    const r = aRespuestaError(errorDeValidacion([{ campo: 'titulo', mensaje: 'El título es obligatorio.' }]), ID);
    expect(r.estado).toBe(400);
    expect(r.cuerpo.codigo).toBe('VALIDACION');
    expect(r.cuerpo.campos).toEqual([{ campo: 'titulo', mensaje: 'El título es obligatorio.' }]);
  });

  it('R20.2 un ZodError se traduce a 400 VALIDACION con campos', () => {
    const resultado = z.object({ aforo: z.number().min(1, 'El aforo debe ser al menos 1.') }).safeParse({ aforo: 0 });
    expect(resultado.success).toBe(false);
    if (resultado.success) return;
    const r = aRespuestaError(resultado.error, ID);
    expect(r.estado).toBe(400);
    expect(r.cuerpo).toMatchObject({ codigo: 'VALIDACION', idSolicitud: ID });
    expect(r.cuerpo.campos).toEqual([{ campo: 'aforo', mensaje: 'El aforo debe ser al menos 1.' }]);
  });

  it('R20.4 una excepción no prevista da 500 ERROR_INTERNO sin mensaje ni traza originales', () => {
    const original = new Error('fallo secreto en tabla Pasate con token abc');
    const r = aRespuestaError(original, ID);
    expect(r.estado).toBe(500);
    expect(r.cuerpo).toEqual({ codigo: 'ERROR_INTERNO', mensaje: MENSAJE_ERROR_INTERNO, idSolicitud: ID });
    const json = JSON.stringify(r.cuerpo);
    expect(json).not.toContain('secreto');
    expect(json).not.toContain('at ');
    expect(aRespuestaError('cadena', ID).cuerpo.codigo).toBe('ERROR_INTERNO');
    expect(aRespuestaError(undefined, ID).estado).toBe(500);
  });

  it('R20.1 un ErrorPasate con estado o código fuera de forma se trata como error interno', () => {
    expect(aRespuestaError(new ErrorPasate('PROHIBIDO', 200, 'x'), ID).cuerpo.codigo).toBe('ERROR_INTERNO');
    expect(aRespuestaError(new ErrorPasate('prohibido', 403, 'x'), ID).cuerpo.codigo).toBe('ERROR_INTERNO');
  });
});
