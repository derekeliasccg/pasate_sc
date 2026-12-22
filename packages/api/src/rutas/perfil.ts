// Perfil_Usuario de la Sesion (Req. 3.5–3.8).
// `PUT /yo/perfil` edita solo el Registro_Cuenta del `sub` del token: no hay forma de nombrar otra
// Cuenta. El esquema depende del Rol del Registro_Cuenta (`esquemaPerfilPara`) y descarta correo,
// Universidad, Rol, Club y cualquier otra clave desconocida (Req. 3.6). En esta tarea el Estudiante
// edita carrera y semestre (los guarda la web tras el registro con Cognito, Req. 2.12); la tarea
// 11.2 amplía los esquemas del core con intereses, presentación y los campos del Organizador.
import type { Hono } from 'hono';
import { errorDeValidacion, ErrorPasate, validarCambiosPerfil } from '@pasate/core';
import type { Dependencias, Entorno } from '../contexto';
import { leerJson } from '../http';
import { cuentaJson } from '../presentacion';

export function rutasPerfil(app: Hono<Entorno>, deps: Dependencias): void {
  app.put('/yo/perfil', async (c) => {
    const cuenta = c.var.cuenta;
    const validado = validarCambiosPerfil(await leerJson(c), cuenta.rol);
    if (!validado.ok) throw errorDeValidacion(validado.campos);
    const actualizada = await deps.repo.guardarPerfil(cuenta.sub, validado.datos);
    if (!actualizada) {
      // El Registro_Cuenta desapareció entre la autenticación y la escritura (p. ej. un reset).
      throw new ErrorPasate('CUENTA_SIN_REGISTRO', 403, 'Tu cuenta no tiene un registro en Pásate. Contacta al equipo de la demo.');
    }
    return c.json(cuentaJson(actualizada), 200);
  });
}
