// /registro: registro de estudiantes con dominios demo (Req. 2.1, 2.3, 2.6, 2.8, 2.12–2.14).
// - Antes de enviar valida con `EsquemaRegistro` y `validarCorreoAutoRegistro` del core, las mismas
//   reglas que aplican la Identidad_Local y el Disparador_Preregistro, y marca cada campo inválido.
// - Los rechazos del servidor (o de Cognito, traducidos por `auth/cognito.ts`) llegan como
//   Respuesta_Error: los que traen `campos` se muestran junto al campo; TOPE_REGISTROS es un aviso.
// - Tras el registro la Sesion ya está activa: se abre `?destino=` (o el Catálogo) sin pedir un
//   nuevo inicio de sesión.
import { useState, type FormEvent } from 'react';
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router';
import {
  listaDominiosPermitidos,
  normalizarCorreo,
  validarCorreoAutoRegistro,
  validarRegistro,
  type CampoError,
  type DatosRegistro,
} from '@pasate/core';
import type { ErrorCliente } from '../api/http';
import { CODIGO_CUENTA_CREADA_SIN_SESION } from '../auth/tipos';
import { consultaDestino, rutaTrasIngresar } from '../sesion/destino';
import { useSesion } from '../sesion/Sesion';
import { Aviso, AvisoError, Boton, Campo, claseBoton, Insignia, Logo } from '../ui';

export const AVISO_DEMO_REGISTRO = `Pásate es una demo. Solo acepta correos ${listaDominiosPermitidos()}. No ingreses datos personales reales.`;

interface Formulario {
  correo: string;
  contrasena: string;
  nombre: string;
  apellido: string;
  carrera: string;
  semestre: string;
}

const INICIAL: Formulario = { correo: '', contrasena: '', nombre: '', apellido: '', carrera: '', semestre: '' };
const CAMPOS = new Set<string>(Object.keys(INICIAL));

const numero = (v: string) => (v.trim() === '' ? Number.NaN : Number(v));

/** Valida el formulario con las reglas del core; devuelve los datos listos para enviar o los errores. */
function validar(f: Formulario): { ok: true; datos: DatosRegistro } | { ok: false; campos: CampoError[] } {
  const r = validarRegistro({ ...f, semestre: numero(f.semestre) });
  const campos = r.ok ? [] : [...r.campos];
  if (!campos.some((c) => c.campo === 'correo')) {
    const correo = validarCorreoAutoRegistro(f.correo);
    if (!correo.ok) campos.unshift({ campo: 'correo', mensaje: correo.mensaje });
  }
  if (!r.ok || campos.length > 0) return { ok: false, campos };
  return { ok: true, datos: { ...r.datos, correo: normalizarCorreo(r.datos.correo) } };
}

type AvisoGeneral = { tipo: 'campos' } | { tipo: 'aviso'; mensaje: string; ingresar?: boolean } | { tipo: 'reintentar'; mensaje: string };

export function Registro() {
  const { estado, registrar } = useSesion();
  const navegar = useNavigate();
  const [params] = useSearchParams();
  const destino = rutaTrasIngresar(params.get('destino'));
  const [f, setF] = useState<Formulario>(INICIAL);
  const [errores, setErrores] = useState<ReadonlyMap<string, string>>(new Map());
  const [aviso, setAviso] = useState<AvisoGeneral | null>(null);
  const [enviando, setEnviando] = useState(false);

  if (estado.tipo === 'activa') return <Navigate to={destino} replace />;

  const cambiar = (clave: keyof Formulario, valor: string) => setF((prev) => ({ ...prev, [clave]: valor }));
  function mostrarError(error: ErrorCliente) {
    const campos = (error.campos ?? []).filter((c) => CAMPOS.has(c.campo));
    if (campos.length > 0) {
      setErrores(new Map(campos.map((c) => [c.campo, c.mensaje])));
      setAviso({ tipo: 'campos' });
    } else if (error.codigo === 'TOPE_REGISTROS' || error.codigo === 'PASO_ADICIONAL_REQUERIDO') {
      setAviso({ tipo: 'aviso', mensaje: error.mensaje });
    } else if (error.codigo === CODIGO_CUENTA_CREADA_SIN_SESION) {
      setAviso({ tipo: 'aviso', mensaje: error.mensaje, ingresar: true });
    } else {
      setAviso({ tipo: 'reintentar', mensaje: error.mensaje });
    }
  }

  async function enviar() {
    const v = validar(f);
    if (!v.ok) {
      setErrores(new Map(v.campos.map((c) => [c.campo, c.mensaje])));
      setAviso({ tipo: 'campos' });
      return;
    }
    setErrores(new Map());
    setAviso(null);
    setEnviando(true);
    const r = await registrar(v.datos);
    setEnviando(false);
    if (r.ok) navegar(destino, { replace: true });
    else mostrarError(r.error);
  }

  function alEnviar(ev: FormEvent<HTMLFormElement>) {
    ev.preventDefault();
    if (!enviando) void enviar();
  }


  return (
    <main className="pagina acceso">
      <div className="acceso-marca">
        <Logo />
        <Insignia />
      </div>
      <h1>Crea tu cuenta de estudiante</h1>
      <Aviso role="note" tono="aviso">
        {AVISO_DEMO_REGISTRO}
      </Aviso>
      <form onSubmit={alEnviar} noValidate className="formulario">
        <Campo
          etiqueta="Correo"
          type="email"
          autoComplete="email"
          maxLength={254}
          value={f.correo}
          onChange={(e) => cambiar('correo', e.target.value)}
          ayuda={`Usa un correo ${listaDominiosPermitidos()}.`}
          error={errores.get('correo')}
          id="correo"
        />
        <Campo
          etiqueta="Contraseña"
          type="password"
          autoComplete="new-password"
          value={f.contrasena}
          onChange={(e) => cambiar('contrasena', e.target.value)}
          ayuda="Al menos 10 caracteres, una letra minúscula y un número, sin espacios."
          error={errores.get('contrasena')}
          id="contrasena"
        />
        <Campo
          etiqueta="Nombre"
          autoComplete="given-name"
          value={f.nombre}
          onChange={(e) => cambiar('nombre', e.target.value)}
          error={errores.get('nombre')}
          id="nombre"
        />
        <Campo
          etiqueta="Apellido"
          autoComplete="family-name"
          value={f.apellido}
          onChange={(e) => cambiar('apellido', e.target.value)}
          error={errores.get('apellido')}
          id="apellido"
        />
        <Campo
          etiqueta="Carrera"
          value={f.carrera}
          onChange={(e) => cambiar('carrera', e.target.value)}
          error={errores.get('carrera')}
          id="carrera"
        />
        <Campo
          etiqueta="Semestre (1 a 12)"
          type="number"
          inputMode="numeric"
          min={1}
          max={12}
          step={1}
          value={f.semestre}
          onChange={(e) => cambiar('semestre', e.target.value)}
          error={errores.get('semestre')}
          id="semestre"
        />
        {aviso?.tipo === 'campos' && <AvisoError mensaje="Revisa los campos marcados." />}
        {aviso?.tipo === 'aviso' && (
          <AvisoError mensaje={aviso.mensaje}>
            {aviso.ingresar && (
              <Link to={`/ingresar${consultaDestino(params.get('destino'))}`} className={claseBoton('secundario')}>
                Ir a ingresar
              </Link>
            )}
          </AvisoError>
        )}
        {aviso?.tipo === 'reintentar' && <AvisoError mensaje={aviso.mensaje} alReintentar={enviando ? undefined : () => void enviar()} />}
        <Boton type="submit" bloque cargando={enviando}>
          {enviando ? 'Creando tu cuenta…' : 'Crear cuenta'}
        </Boton>
      </form>
      <p className="acceso-pie">
        ¿Ya tienes cuenta? <Link className="enlace-tactil" to={`/ingresar${consultaDestino(params.get('destino'))}`}>Ingresa</Link>
      </p>
    </main>
  );
}
