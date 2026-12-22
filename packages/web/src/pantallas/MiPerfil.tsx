// /perfil: Mi_Perfil en la interfaz del Rol de la Sesion (Req. 3.1–3.4).
// - Lee la Cuenta con `GET /yo`; correo, Universidad, Rol y Club se muestran como texto de solo
//   lectura, nunca como campos editables (Req. 3.4).
// - Estudiante: nombre, apellido, carrera, semestre, intereses y presentación (Req. 3.2).
//   Organizador: nombre y apellido, con enlace a Mi club (Req. 3.3).
// - Valida con `validarCambiosPerfil` del core (el mismo esquema que la API) antes de enviar y
//   muestra cada error junto a su campo, también los `campos` de la Respuesta_Error (Req. 3.7, 15.3).
// - Tras guardar, confirma en la misma pantalla y refresca la Sesion para que la cabecera muestre el
//   nombre nuevo; si quedan carrera y semestre, retira el aviso de perfil pendiente del registro.
import { useCallback, useEffect, useRef, useState, type FormEvent, type KeyboardEvent, type ReactNode } from 'react';
import { Link } from 'react-router';
import {
  claveInteres,
  MAX_INTERESES,
  MAX_LONGITUD_INTERES,
  MAX_LONGITUD_PRESENTACION,
  MENSAJES_PERFIL,
  validarCambiosPerfil,
  type CampoError,
  type Rol,
} from '@pasate/core';
import type { ErrorCliente, Resultado } from '../api/http';
import type { CuentaApi } from '../api/tipos';
import { AvisoError, Cargando } from '../componentes/Rutas';
import { useServicios, useSesion } from '../sesion/Sesion';

const TEXTO_ROL: Readonly<Record<Rol, string>> = {
  ESTUDIANTE: 'Estudiante',
  ORGANIZADOR: 'Organizador',
};

interface Formulario {
  nombre: string;
  apellido: string;
  carrera: string;
  semestre: string;
  intereses: string[];
  presentacion: string;
}

const CAMPOS = new Set<string>(['nombre', 'apellido', 'carrera', 'semestre', 'intereses', 'presentacion']);

function desdeCuenta(c: CuentaApi): Formulario {
  return {
    nombre: c.nombre,
    apellido: c.apellido,
    carrera: c.perfil.carrera ?? '',
    semestre: c.perfil.semestre !== undefined ? String(c.perfil.semestre) : '',
    intereses: [...c.perfil.intereses],
    presentacion: c.perfil.presentacion ?? '',
  };
}

const numero = (v: string) => (v.trim() === '' ? Number.NaN : Number(v));

/**
 * Cuerpo de `PUT /yo/perfil` según el Rol. Carrera y semestre vacíos se omiten si la Cuenta aún no
 * los tenía (registro con perfil pendiente), para poder guardar el resto sin completarlos.
 */
function aCuerpo(f: Formulario, cuenta: CuentaApi): Record<string, unknown> {
  if (cuenta.rol === 'ORGANIZADOR') return { nombre: f.nombre, apellido: f.apellido };
  const cuerpo: Record<string, unknown> = {
    nombre: f.nombre,
    apellido: f.apellido,
    intereses: f.intereses,
    presentacion: f.presentacion,
  };
  if (f.carrera.trim() !== '' || cuenta.perfil.carrera !== undefined) cuerpo.carrera = f.carrera;
  if (f.semestre.trim() !== '' || cuenta.perfil.semestre !== undefined) cuerpo.semestre = numero(f.semestre);
  return cuerpo;
}

const idError = (campo: string) => `error-${campo}`;

/** Atributos que asocian un control con su ayuda y su error (Req. 15.3). */
interface PropsAccesibles {
  'aria-invalid'?: true;
  'aria-describedby'?: string;
}

function Campo({ id, etiqueta, error, children }: { id: string; etiqueta: string; error?: string; children: ReactNode }) {
  return (
    <div className="campo">
      <label htmlFor={id}>{etiqueta}</label>
      {children}
      {error && (
        <p id={idError(id)} className="error-campo">
          {error}
        </p>
      )}
    </div>
  );
}

export function MiPerfil() {
  const { api } = useServicios();
  const [r, setR] = useState<Resultado<CuentaApi> | null>(null);
  const ultimaLectura = useRef(0);

  const cargar = useCallback(async () => {
    const mia = ++ultimaLectura.current;
    setR(null);
    const res = await api.obtenerYo();
    if (mia === ultimaLectura.current) setR(res);
  }, [api]);

  useEffect(() => {
    void cargar();
    return () => {
      ultimaLectura.current++;
    };
  }, [cargar]);

  return (
    <section>
      <h1>Mi perfil</h1>
      {r === null && <Cargando texto="Cargando tu perfil…" />}
      {r && !r.ok && <AvisoError mensaje={r.error.mensaje} alReintentar={() => void cargar()} />}
      {r?.ok && <ContenidoPerfil cuenta={r.datos} alGuardar={(cuenta) => setR({ ok: true, datos: cuenta })} />}
    </section>
  );
}

type Aviso = { tipo: 'guardado' } | { tipo: 'campos' } | { tipo: 'error'; mensaje: string };

function ContenidoPerfil({ cuenta, alGuardar }: { cuenta: CuentaApi; alGuardar: (c: CuentaApi) => void }) {
  const { api } = useServicios();
  const { refrescarCuenta, descartarPerfilPendiente } = useSesion();
  const [f, setF] = useState<Formulario>(() => desdeCuenta(cuenta));
  const [errores, setErrores] = useState<ReadonlyMap<string, string>>(new Map());
  const [aviso, setAviso] = useState<Aviso | null>(null);
  const [enviando, setEnviando] = useState(false);
  const esEstudiante = cuenta.rol === 'ESTUDIANTE';

  const cambiar = <K extends keyof Formulario>(clave: K, valor: Formulario[K]) => {
    setF((prev) => ({ ...prev, [clave]: valor }));
    if (aviso?.tipo === 'guardado') setAviso(null);
  };
  const ponerError = (campo: string, mensaje: string | null) =>
    setErrores((prev) => {
      const nuevo = new Map(prev);
      if (mensaje === null) nuevo.delete(campo);
      else nuevo.set(campo, mensaje);
      return nuevo;
    });
  const accesible = (campo: string, ...extra: string[]): PropsAccesibles => {
    const descripciones = [...extra, ...(errores.has(campo) ? [idError(campo)] : [])];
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
    } else {
      setAviso({ tipo: 'error', mensaje: error.mensaje });
    }
  }

  async function enviar() {
    const cuerpo = aCuerpo(f, cuenta);
    const v = validarCambiosPerfil(cuerpo, cuenta.rol);
    if (!v.ok) {
      setErrores(new Map(v.campos.map((c: CampoError) => [c.campo, c.mensaje])));
      setAviso({ tipo: 'campos' });
      return;
    }
    setErrores(new Map());
    setAviso(null);
    setEnviando(true);
    const res = await api.guardarPerfil(v.datos);
    if (!res.ok) {
      setEnviando(false);
      mostrarError(res.error);
      return;
    }
    setF(desdeCuenta(res.datos));
    alGuardar(res.datos);
    if (res.datos.perfil.carrera !== undefined && res.datos.perfil.semestre !== undefined) descartarPerfilPendiente();
    await refrescarCuenta();
    setEnviando(false);
    setAviso({ tipo: 'guardado' });
  }

  function alEnviar(ev: FormEvent<HTMLFormElement>) {
    ev.preventDefault();
    if (!enviando) void enviar();
  }

  return (
    <>
      <dl className="datos" aria-label="Datos de tu cuenta (solo lectura)">
        <dt>Correo</dt>
        <dd>{cuenta.correo}</dd>
        <dt>Universidad</dt>
        <dd>{cuenta.universidad}</dd>
        <dt>Rol</dt>
        <dd>{TEXTO_ROL[cuenta.rol]}</dd>
        {!esEstudiante && (
          <>
            <dt>Club</dt>
            <dd>{cuenta.club?.nombre ?? 'Club no disponible'}</dd>
          </>
        )}
      </dl>
      <p className="ayuda">El correo, la universidad, el rol{esEstudiante ? '' : ' y el club'} no se pueden cambiar.</p>
      {!esEstudiante && (
        <p>
          <Link to="/org/club">Ir a Mi club</Link>
        </p>
      )}

      <form onSubmit={alEnviar} noValidate className="formulario" aria-label="Editar mi perfil">
        <Campo id="nombre" etiqueta="Nombre" error={errores.get('nombre')}>
          <input
            id="nombre"
            autoComplete="given-name"
            maxLength={60}
            value={f.nombre}
            onChange={(e) => cambiar('nombre', e.target.value)}
            {...accesible('nombre')}
          />
        </Campo>
        <Campo id="apellido" etiqueta="Apellido" error={errores.get('apellido')}>
          <input
            id="apellido"
            autoComplete="family-name"
            maxLength={60}
            value={f.apellido}
            onChange={(e) => cambiar('apellido', e.target.value)}
            {...accesible('apellido')}
          />
        </Campo>
        {esEstudiante && (
          <>
            <Campo id="carrera" etiqueta="Carrera" error={errores.get('carrera')}>
              <input id="carrera" maxLength={80} value={f.carrera} onChange={(e) => cambiar('carrera', e.target.value)} {...accesible('carrera')} />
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
            <EditorIntereses
              intereses={f.intereses}
              error={errores.get('intereses')}
              alCambiar={(lista) => {
                cambiar('intereses', lista);
                ponerError('intereses', null);
              }}
              alError={(mensaje) => ponerError('intereses', mensaje)}
              accesible={accesible}
            />
            <Campo id="presentacion" etiqueta="Presentación breve" error={errores.get('presentacion')}>
              <textarea
                id="presentacion"
                rows={4}
                maxLength={MAX_LONGITUD_PRESENTACION}
                value={f.presentacion}
                onChange={(e) => cambiar('presentacion', e.target.value)}
                {...accesible('presentacion', 'contador-presentacion')}
              />
              <p id="contador-presentacion" className="ayuda">
                {f.presentacion.length} de {MAX_LONGITUD_PRESENTACION} caracteres
              </p>
            </Campo>
          </>
        )}
        {aviso?.tipo === 'campos' && (
          <p className="aviso aviso-error" role="alert">
            Revisa los campos marcados.
          </p>
        )}
        {aviso?.tipo === 'error' && (
          <div className="aviso aviso-error" role="alert">
            <p>{aviso.mensaje}</p>
            <button type="button" onClick={() => void enviar()} disabled={enviando}>
              Reintentar
            </button>
          </div>
        )}
        {aviso?.tipo === 'guardado' && (
          <p className="aviso aviso-exito" role="status">
            Perfil guardado.
          </p>
        )}
        <button type="submit" disabled={enviando}>
          {enviando ? 'Guardando…' : 'Guardar cambios'}
        </button>
      </form>
    </>
  );
}

/**
 * Lista editable de hasta 5 intereses (Req. 3.2, 3.7, 15.6). Se agregan con el botón o con Enter
 * en el campo de texto, y cada etiqueta tiene su botón "Quitar". Tras quitar uno, el foco vuelve al
 * campo de texto para seguir con el teclado.
 */
function EditorIntereses({
  intereses,
  error,
  alCambiar,
  alError,
  accesible,
}: {
  intereses: string[];
  error?: string;
  alCambiar: (lista: string[]) => void;
  alError: (mensaje: string) => void;
  accesible: (campo: string, ...extra: string[]) => PropsAccesibles;
}) {
  const [nuevo, setNuevo] = useState('');
  const entrada = useRef<HTMLInputElement>(null);

  // El campo y el botón no se deshabilitan al llegar a 5: así no pierden el foco ni salen del orden
  // de tabulación, y el intento de agregar otro explica el límite.
  function agregar() {
    const texto = nuevo.trim();
    if (texto === '' || texto.length > MAX_LONGITUD_INTERES) return alError(MENSAJES_PERFIL.interes);
    if (intereses.length >= MAX_INTERESES) return alError(MENSAJES_PERFIL.interesesMax);
    if (intereses.some((i) => claveInteres(i) === claveInteres(texto))) return alError(MENSAJES_PERFIL.interesesDuplicados);
    alCambiar([...intereses, texto]);
    setNuevo('');
  }

  function quitar(indice: number) {
    alCambiar(intereses.filter((_, i) => i !== indice));
    entrada.current?.focus();
  }

  function alTeclear(ev: KeyboardEvent<HTMLInputElement>) {
    if (ev.key === 'Enter') {
      ev.preventDefault();
      agregar();
    }
  }

  return (
    <div className="campo">
      <label htmlFor="nuevo-interes">Intereses</label>
      <p id="ayuda-intereses" className="ayuda">
        Hasta {MAX_INTERESES} intereses de 1 a {MAX_LONGITUD_INTERES} caracteres. Escribe uno y pulsa Enter o Agregar.
      </p>
      {intereses.length > 0 ? (
        <ul className="lista-intereses" aria-label="Tus intereses">
          {intereses.map((interes, i) => (
            <li key={`${i}-${interes}`} className="interes">
              <span>{interes}</span>
              <button type="button" className="boton-secundario" onClick={() => quitar(i)} aria-label={`Quitar ${interes}`}>
                Quitar
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="ayuda">Aún no agregas intereses.</p>
      )}
      <div className="fila-agregar">
        <input
          id="nuevo-interes"
          ref={entrada}
          maxLength={MAX_LONGITUD_INTERES}
          value={nuevo}
          onChange={(e) => setNuevo(e.target.value)}
          onKeyDown={alTeclear}
          {...accesible('intereses', 'ayuda-intereses')}
        />
        <button type="button" onClick={agregar}>
          Agregar
        </button>
      </div>
      <p className="ayuda" aria-live="polite">
        {intereses.length} de {MAX_INTERESES} intereses
      </p>
      {error && (
        <p id={idError('intereses')} className="error-campo">
          {error}
        </p>
      )}
    </div>
  );
}
