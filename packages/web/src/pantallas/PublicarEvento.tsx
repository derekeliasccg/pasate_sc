// /org/eventos/nuevo: formulario de publicación en 3 secciones (Req. 6.18).
// Valida con `validarEventoNuevo` de `@pasate/core` (el mismo esquema que la API) antes de enviar,
// y muestra junto a cada campo los errores locales o los `campos` de la Respuesta_Error.
import { useState, type FormEvent, type ReactNode } from 'react';
import { useNavigate } from 'react-router';
import {
  cupoInterno,
  UNIVERSIDADES,
  validarEventoNuevo,
  type CampoError,
  type Modalidad,
  type Politica,
  type Universidad,
} from '@pasate/core';
import { TEXTO_MODALIDAD } from '../formato';
import { useCuenta, useServicios } from '../sesion/Sesion';

interface Formulario {
  titulo: string;
  descripcion: string;
  facilitadorNombre: string;
  facilitadorResena: string;
  fecha: string;
  horaInicio: string;
  horaFin: string;
  modalidad: Modalidad;
  sedeCampus: string;
  sedeLugar: string;
  enlaceAcceso: string;
  instrucciones: string;
  aforo: string;
  politica: Politica;
  invitadas: Universidad[];
  cupoExterno: string;
}

const INICIAL: Formulario = {
  titulo: '',
  descripcion: '',
  facilitadorNombre: '',
  facilitadorResena: '',
  fecha: '',
  horaInicio: '',
  horaFin: '',
  modalidad: 'PRESENCIAL',
  sedeCampus: '',
  sedeLugar: '',
  enlaceAcceso: '',
  instrucciones: '',
  aforo: '',
  politica: 'PUBLICO_GENERAL',
  invitadas: [],
  cupoExterno: '',
};

const TEXTO_POLITICA: Readonly<Record<Politica, string>> = {
  SOLO_PROPIA: 'Solo estudiantes de mi universidad',
  INVITADAS: 'Mi universidad y universidades invitadas',
  PUBLICO_GENERAL: 'Estudiantes de cualquier universidad',
};

/** Campos del formulario que la API conoce con otro nombre en `campos`. */
const CAMPOS_CONOCIDOS = new Set([
  'titulo',
  'descripcion',
  'facilitador',
  'inicio',
  'fin',
  'modalidad',
  'sede',
  'enlaceAcceso',
  'instrucciones',
  'aforo',
  'politica',
  'invitadas',
  'cupoExterno',
]);

const numero = (v: string) => (v.trim() === '' ? Number.NaN : Number(v));

/** Cuerpo de `POST /eventos` con la forma de `EsquemaEventoNuevo`. */
function aCuerpo(f: Formulario) {
  return {
    titulo: f.titulo,
    descripcion: f.descripcion,
    facilitador: { nombre: f.facilitadorNombre, resena: f.facilitadorResena },
    fecha: f.fecha,
    horaInicio: f.horaInicio,
    horaFin: f.horaFin,
    modalidad: f.modalidad,
    ...(f.modalidad !== 'VIRTUAL' ? { sede: { campus: f.sedeCampus, lugar: f.sedeLugar } } : {}),
    ...(f.modalidad !== 'PRESENCIAL' ? { enlaceAcceso: f.enlaceAcceso } : {}),
    instrucciones: f.instrucciones,
    aforo: numero(f.aforo),
    politica: f.politica,
    invitadas: f.politica === 'INVITADAS' ? f.invitadas : [],
    cupoExterno: f.politica === 'SOLO_PROPIA' ? 0 : numero(f.cupoExterno),
  };
}

const idError = (campo: string) => `error-${campo}`;

function MensajeCampo({ campo, errores }: { campo: string; errores: ReadonlyMap<string, string> }) {
  const mensaje = errores.get(campo);
  if (!mensaje) return null;
  return (
    <p id={idError(campo)} className="error-campo">
      {mensaje}
    </p>
  );
}

function Campo({ id, etiqueta, children, ayuda }: { id: string; etiqueta: string; children: ReactNode; ayuda?: ReactNode }) {
  return (
    <div className="campo">
      <label htmlFor={id}>{etiqueta}</label>
      {children}
      {ayuda}
    </div>
  );
}

export function PublicarEvento() {
  const { api } = useServicios();
  const cuenta = useCuenta();
  const navegar = useNavigate();
  const [f, setF] = useState<Formulario>(INICIAL);
  const [errores, setErrores] = useState<ReadonlyMap<string, string>>(new Map());
  const [errorGeneral, setErrorGeneral] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);

  // Universidad del Organizador = Universidad del Club_Anfitrion (la API la vuelve a tomar del Registro_Cuenta).
  const anfitriona = cuenta.universidad;
  const otras = UNIVERSIDADES.filter((u) => u !== anfitriona);

  const cambiar = <K extends keyof Formulario>(clave: K, valor: Formulario[K]) => setF((prev) => ({ ...prev, [clave]: valor }));
  const accesible = (campo: string) =>
    errores.has(campo) ? { 'aria-invalid': true as const, 'aria-describedby': idError(campo) } : {};

  function mostrarErrores(campos: readonly CampoError[]) {
    setErrores(new Map(campos.map((c) => [c.campo, c.mensaje])));
    const desconocidos = campos.filter((c) => !CAMPOS_CONOCIDOS.has(c.campo));
    setErrorGeneral(desconocidos.length > 0 ? desconocidos.map((c) => c.mensaje).join(' ') : 'Revisa los campos marcados.');
  }

  async function enviar(ev: FormEvent<HTMLFormElement>) {
    ev.preventDefault();
    const cuerpo = aCuerpo(f);
    const local = validarEventoNuevo(cuerpo, anfitriona, new Date());
    if (!local.ok) {
      mostrarErrores(local.campos);
      return;
    }
    setEnviando(true);
    setErrores(new Map());
    setErrorGeneral(null);
    const r = await api.publicarEvento(cuerpo);
    setEnviando(false);
    if (r.ok) {
      navegar(`/eventos/${encodeURIComponent(r.datos.evento.id)}`);
      return;
    }
    if (r.error.campos && r.error.campos.length > 0) mostrarErrores(r.error.campos);
    else setErrorGeneral(r.error.mensaje);
  }

  const aforo = numero(f.aforo);
  const externo = f.politica === 'SOLO_PROPIA' ? 0 : numero(f.cupoExterno);
  const interno = Number.isInteger(aforo) && Number.isInteger(externo) ? cupoInterno({ aforo, cupoExterno: externo }) : null;

  return (
    <section>
      <h1>Publicar evento</h1>
      <form onSubmit={(ev) => void enviar(ev)} noValidate className="formulario">
        <fieldset>
          <legend>Información del evento</legend>
          <Campo id="titulo" etiqueta="Título" ayuda={<MensajeCampo campo="titulo" errores={errores} />}>
            <input id="titulo" value={f.titulo} onChange={(e) => cambiar('titulo', e.target.value)} maxLength={120} {...accesible('titulo')} />
          </Campo>
          <Campo id="descripcion" etiqueta="Descripción" ayuda={<MensajeCampo campo="descripcion" errores={errores} />}>
            <textarea
              id="descripcion"
              rows={4}
              value={f.descripcion}
              onChange={(e) => cambiar('descripcion', e.target.value)}
              maxLength={2000}
              {...accesible('descripcion')}
            />
          </Campo>
          <Campo id="facilitadorNombre" etiqueta="Nombre del facilitador">
            <input
              id="facilitadorNombre"
              value={f.facilitadorNombre}
              onChange={(e) => cambiar('facilitadorNombre', e.target.value)}
              maxLength={80}
              {...accesible('facilitador')}
            />
          </Campo>
          <Campo id="facilitadorResena" etiqueta="Reseña del facilitador (opcional)" ayuda={<MensajeCampo campo="facilitador" errores={errores} />}>
            <textarea
              id="facilitadorResena"
              rows={2}
              value={f.facilitadorResena}
              onChange={(e) => cambiar('facilitadorResena', e.target.value)}
              maxLength={280}
              {...accesible('facilitador')}
            />
          </Campo>
        </fieldset>

        <fieldset>
          <legend>Fecha y lugar</legend>
          <p className="ayuda">Fecha y horas en hora de Guayaquil.</p>
          <Campo id="fecha" etiqueta="Fecha">
            <input id="fecha" type="date" value={f.fecha} onChange={(e) => cambiar('fecha', e.target.value)} {...accesible('inicio')} />
          </Campo>
          <Campo id="horaInicio" etiqueta="Hora de inicio" ayuda={<MensajeCampo campo="inicio" errores={errores} />}>
            <input
              id="horaInicio"
              type="time"
              value={f.horaInicio}
              onChange={(e) => cambiar('horaInicio', e.target.value)}
              {...accesible('inicio')}
            />
          </Campo>
          <Campo id="horaFin" etiqueta="Hora de fin" ayuda={<MensajeCampo campo="fin" errores={errores} />}>
            <input id="horaFin" type="time" value={f.horaFin} onChange={(e) => cambiar('horaFin', e.target.value)} {...accesible('fin')} />
          </Campo>
          <Campo id="modalidad" etiqueta="Modalidad" ayuda={<MensajeCampo campo="modalidad" errores={errores} />}>
            <select id="modalidad" value={f.modalidad} onChange={(e) => cambiar('modalidad', e.target.value as Modalidad)} {...accesible('modalidad')}>
              {(Object.keys(TEXTO_MODALIDAD) as Modalidad[]).map((m) => (
                <option key={m} value={m}>
                  {TEXTO_MODALIDAD[m]}
                </option>
              ))}
            </select>
          </Campo>
          {f.modalidad !== 'VIRTUAL' && (
            <>
              <Campo id="sedeCampus" etiqueta="Campus">
                <input id="sedeCampus" value={f.sedeCampus} onChange={(e) => cambiar('sedeCampus', e.target.value)} maxLength={120} />
              </Campo>
              <Campo id="sedeLugar" etiqueta="Lugar (edificio, aula o punto de encuentro)" ayuda={<MensajeCampo campo="sede" errores={errores} />}>
                <input
                  id="sedeLugar"
                  value={f.sedeLugar}
                  onChange={(e) => cambiar('sedeLugar', e.target.value)}
                  maxLength={200}
                  {...accesible('sede')}
                />
              </Campo>
            </>
          )}
          {f.modalidad !== 'PRESENCIAL' && (
            <Campo id="enlaceAcceso" etiqueta="Enlace de acceso (https)" ayuda={<MensajeCampo campo="enlaceAcceso" errores={errores} />}>
              <input
                id="enlaceAcceso"
                type="url"
                inputMode="url"
                value={f.enlaceAcceso}
                onChange={(e) => cambiar('enlaceAcceso', e.target.value)}
                {...accesible('enlaceAcceso')}
              />
            </Campo>
          )}
          <Campo id="instrucciones" etiqueta="Instrucciones para visitantes" ayuda={<MensajeCampo campo="instrucciones" errores={errores} />}>
            <textarea
              id="instrucciones"
              rows={3}
              value={f.instrucciones}
              onChange={(e) => cambiar('instrucciones', e.target.value)}
              maxLength={1000}
              {...accesible('instrucciones')}
            />
          </Campo>
        </fieldset>

        <fieldset>
          <legend>Inscripción</legend>
          <Campo id="aforo" etiqueta="Aforo" ayuda={<MensajeCampo campo="aforo" errores={errores} />}>
            <input
              id="aforo"
              type="number"
              inputMode="numeric"
              min={1}
              max={500}
              value={f.aforo}
              onChange={(e) => cambiar('aforo', e.target.value)}
              {...accesible('aforo')}
            />
          </Campo>
          <Campo id="politica" etiqueta="¿Quién puede reservar?" ayuda={<MensajeCampo campo="politica" errores={errores} />}>
            <select id="politica" value={f.politica} onChange={(e) => cambiar('politica', e.target.value as Politica)} {...accesible('politica')}>
              {(Object.keys(TEXTO_POLITICA) as Politica[]).map((p) => (
                <option key={p} value={p}>
                  {TEXTO_POLITICA[p]}
                </option>
              ))}
            </select>
          </Campo>
          {f.politica === 'INVITADAS' && (
            <fieldset className="grupo">
              <legend>Universidades invitadas</legend>
              {otras.map((u) => (
                <label key={u} className="opcion">
                  <input
                    type="checkbox"
                    checked={f.invitadas.includes(u)}
                    onChange={(e) =>
                      cambiar('invitadas', e.target.checked ? [...f.invitadas, u] : f.invitadas.filter((x) => x !== u))
                    }
                    {...accesible('invitadas')}
                  />
                  {u}
                </label>
              ))}
              <MensajeCampo campo="invitadas" errores={errores} />
            </fieldset>
          )}
          <Campo
            id="cupoExterno"
            etiqueta="Cupo externo (para otras universidades)"
            ayuda={
              <>
                <MensajeCampo campo="cupoExterno" errores={errores} />
                <p className="ayuda" aria-live="polite">
                  Cupo interno resultante: {interno ?? '—'}
                </p>
              </>
            }
          >
            <input
              id="cupoExterno"
              type="number"
              inputMode="numeric"
              min={0}
              value={f.politica === 'SOLO_PROPIA' ? '0' : f.cupoExterno}
              disabled={f.politica === 'SOLO_PROPIA'}
              onChange={(e) => cambiar('cupoExterno', e.target.value)}
              {...accesible('cupoExterno')}
            />
          </Campo>
        </fieldset>

        {errorGeneral && (
          <p className="aviso aviso-error" role="alert">
            {errorGeneral}
          </p>
        )}
        <button type="submit" disabled={enviando}>
          {enviando ? 'Publicando…' : 'Publicar evento'}
        </button>
      </form>
    </section>
  );
}
