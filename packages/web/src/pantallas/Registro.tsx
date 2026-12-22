// /registro: registro de estudiantes con dominios demo (Req. 2.1, 2.3, 2.6, 2.8, 2.12–2.14).
// - Antes de enviar valida con `EsquemaRegistro` y `validarCorreoAutoRegistro` del core, las mismas
//   reglas que aplican la Identidad_Local y el Disparador_Preregistro, y marca cada campo inválido.
// - Los rechazos del servidor (o de Cognito, traducidos por `auth/cognito.ts`) llegan como
//   Respuesta_Error: los que traen `campos` se muestran junto al campo; TOPE_REGISTROS es un aviso.
// - Tras el registro la Sesion ya está activa: se abre `?destino=` (o el Catálogo) sin pedir un
//   nuevo inicio de sesión.
import { useState, type FormEvent, type ReactNode } from 'react';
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

const idError = (campo: string) => `error-${campo}`;

function Campo({ id, etiqueta, error, ayuda, children }: { id: string; etiqueta: string; error?: string; ayuda?: string; children: ReactNode }) {
  return (
    <div className="campo">
      <label htmlFor={id}>{etiqueta}</label>
      {ayuda && (
        <p id={`ayuda-${id}`} className="ayuda">
          {ayuda}
        </p>
      )}
      {children}
      {error && (
        <p id={idError(id)} className="error-campo">
          {error}
        </p>
      )}
    </div>
  );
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
  const accesible = (campo: string, conAyuda = false) => {
    const descripciones = [conAyuda ? `ayuda-${campo}` : null, errores.has(campo) ? idError(campo) : null].filter(Boolean);
    return {
      ...(errores.has(campo) ? { 'aria-invalid': true as const } : {}),
      ...(descripciones.length > 0 ? { 'aria-describedby': descripciones.join(' ') } : {}),
    };
  };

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
    <main className="contenedor contenedor-estrecho">
      <h1>
        Crea tu cuenta de estudiante <span className="insignia">Demo</span>
      </h1>
      <p className="aviso" role="note">
        {AVISO_DEMO_REGISTRO}
      </p>
      <form onSubmit={alEnviar} noValidate className="formulario">
        <Campo id="correo" etiqueta="Correo" error={errores.get('correo')} ayuda={`Usa un correo ${listaDominiosPermitidos()}.`}>
          <input
            id="correo"
            type="email"
            autoComplete="email"
            value={f.correo}
            onChange={(e) => cambiar('correo', e.target.value)}
            maxLength={254}
            {...accesible('correo', true)}
          />
        </Campo>
        <Campo
          id="contrasena"
          etiqueta="Contraseña"
          error={errores.get('contrasena')}
          ayuda="Al menos 10 caracteres, una letra minúscula y un número, sin espacios."
        >
          <input
            id="contrasena"
            type="password"
            autoComplete="new-password"
            value={f.contrasena}
            onChange={(e) => cambiar('contrasena', e.target.value)}
            {...accesible('contrasena', true)}
          />
        </Campo>
        <Campo id="nombre" etiqueta="Nombre" error={errores.get('nombre')}>
          <input id="nombre" autoComplete="given-name" value={f.nombre} onChange={(e) => cambiar('nombre', e.target.value)} {...accesible('nombre')} />
        </Campo>
        <Campo id="apellido" etiqueta="Apellido" error={errores.get('apellido')}>
          <input
            id="apellido"
            autoComplete="family-name"
            value={f.apellido}
            onChange={(e) => cambiar('apellido', e.target.value)}
            {...accesible('apellido')}
          />
        </Campo>
        <Campo id="carrera" etiqueta="Carrera" error={errores.get('carrera')}>
          <input id="carrera" value={f.carrera} onChange={(e) => cambiar('carrera', e.target.value)} {...accesible('carrera')} />
        </Campo>
        <Campo id="semestre" etiqueta="Semestre (1 a 12)" error={errores.get('semestre')}>
          <input
            id="semestre"
            type="number"
            inputMode="numeric"
            min={1}
            max={12}
            step={1}
            value={f.semestre}
            onChange={(e) => cambiar('semestre', e.target.value)}
            {...accesible('semestre')}
          />
        </Campo>
        {aviso?.tipo === 'campos' && (
          <p className="aviso aviso-error" role="alert">
            Revisa los campos marcados.
          </p>
        )}
        {aviso?.tipo === 'aviso' && (
          <div className="aviso aviso-error" role="alert">
            <p>{aviso.mensaje}</p>
            {aviso.ingresar && <Link to={`/ingresar${consultaDestino(params.get('destino'))}`}>Ir a ingresar</Link>}
          </div>
        )}
        {aviso?.tipo === 'reintentar' && (
          <div className="aviso aviso-error" role="alert">
            <p>{aviso.mensaje}</p>
            <button type="button" onClick={() => void enviar()} disabled={enviando}>
              Reintentar
            </button>
          </div>
        )}
        <button type="submit" disabled={enviando}>
          {enviando ? 'Creando tu cuenta…' : 'Crear cuenta'}
        </button>
      </form>
      <p>
        ¿Ya tienes cuenta? <Link to={`/ingresar${consultaDestino(params.get('destino'))}`}>Ingresa</Link>
      </p>
    </main>
  );
}
