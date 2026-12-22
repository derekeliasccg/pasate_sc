// Cuenta y Perfil_Usuario de la Sesion (Req. 3.1–3.8).
// - `GET /yo` devuelve el Registro_Cuenta del `sub` del token y, para un Organizador, el resumen de
//   su Club (Req. 3.3).
// - `PUT /yo/perfil` edita solo el Registro_Cuenta del `sub` del token: no hay forma de nombrar otra
//   Cuenta (Req. 3.8). El esquema depende del Rol del Registro_Cuenta, nunca del cuerpo
//   (`validarCambiosPerfil`): el Estudiante edita nombre, apellido, carrera, semestre, intereses y
//   presentación; el Organizador, nombre y apellido. Correo, Universidad, Rol, Club, `sub` y
//   cualquier otra clave se descartan sin modificarlos (Req. 3.6).
import type { Hono } from 'hono';
import { errorDeValidacion, ErrorPasate, validarCambiosPerfil, type Club, type RegistroCuenta } from '@pasate/core';
import type { Dependencias, Entorno } from '../contexto';
import { leerJson } from '../http';
import { cuentaJson } from '../presentacion';
import type { Repositorio } from '../repositorio/tipos';

/** Club del Registro_Cuenta de un Organizador; `null` para Estudiantes o si el Club ya no existe. */
async function clubDeCuenta(repo: Repositorio, cuenta: RegistroCuenta): Promise<Club | null> {
  if (cuenta.rol !== 'ORGANIZADOR' || cuenta.clubId === undefined) return null;
  return repo.obtenerClub(cuenta.clubId);
}

export function rutasPerfil(app: Hono<Entorno>, deps: Dependencias): void {
  app.get('/yo', async (c) => {
    const cuenta = c.var.cuenta;
    return c.json(cuentaJson(cuenta, await clubDeCuenta(deps.repo, cuenta)));
  });

  app.put('/yo/perfil', async (c) => {
    const cuenta = c.var.cuenta;
    const validado = validarCambiosPerfil(await leerJson(c), cuenta.rol);
    if (!validado.ok) throw errorDeValidacion(validado.campos);
    const actualizada = await deps.repo.guardarPerfil(cuenta.sub, validado.datos);
    if (!actualizada) {
      // El Registro_Cuenta desapareció entre la autenticación y la escritura (p. ej. un reset).
      throw new ErrorPasate('CUENTA_SIN_REGISTRO', 403, 'Tu cuenta no tiene un registro en Pásate. Contacta al equipo de la demo.');
    }
    return c.json(cuentaJson(actualizada, await clubDeCuenta(deps.repo, actualizada)), 200);
  });
}
