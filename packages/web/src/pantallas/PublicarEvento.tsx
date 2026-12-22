// /org/eventos/nuevo: formulario de publicación en 3 secciones (Req. 6.18).
// Valida con `validarEventoNuevo` de `@pasate/core` (el mismo esquema que la API) antes de enviar,
// y muestra junto a cada campo los errores locales o los `campos` de la Respuesta_Error.
// Comportamiento del formulario:
// - Con la política Invitadas se ofrecen solo las Universidades distintas de la anfitriona (Req. 6.19).
// - Con Solo_Propia el cupo externo queda en 0 y deshabilitado (Req. 6.20).
// - Mientras se edita el aforo o el cupo externo se muestra el cupo interno resultante (Req. 6.21).
import { useState, type FormEvent } from 'react';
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
import { AvisoError, Boton, Campo } from '../ui';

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

/** Universidades que se pueden invitar: todas menos la anfitriona (Req. 6.19). */
export const universidadesInvitables = (anfitriona: Universidad): Universidad[] => UNIVERSIDADES.filter((u) => u !== anfitriona);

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
  const otras = universidadesInvitables(anfitriona);

  const cambiar = <K extends keyof Formulario>(clave: K, valor: Formulario[K]) => setF((prev) => ({ ...prev, [clave]: valor }));

  function mostrarErrores(campos: readonly CampoError[]) {
    setErrores(new Map(campos.map((c) => [c.campo, c.mensaje])));
    const desconocidos = campos.filter((c) => !CAMPOS_CONOCIDOS.has(c.campo));
    setErrorGeneral(desconocidos.length > 0 ? desconocidos.map((c) => c.mensaje).join(' ') : 'Revisa los campos marcados.');
  }

  async function enviar(ev: FormEvent<HTMLFormElement>) {
    ev.preventDefault();
    if (enviando) return;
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
      // La ficha muestra la confirmación de la publicación (Req. 14.6).
      navegar(`/eventos/${encodeURIComponent(r.datos.evento.id)}`, { state: { publicado: true } });
      return;
    }
    if (r.error.campos && r.error.campos.length > 0) mostrarErrores(r.error.campos);
    else setErrorGeneral(r.error.mensaje);
  }

  const soloPropia = f.politica === 'SOLO_PROPIA';
  const aforo = numero(f.aforo);
  const externo = soloPropia ? 0 : numero(f.cupoExterno);
  const interno = Number.isInteger(aforo) && Number.isInteger(externo) ? cupoInterno({ aforo, cupoExterno: externo }) : null;
  const internoValido = interno !== null && interno >= 0 ? interno : null;

  // El error de `inicio` va bajo la fecha si habla de la fecha y, si no, bajo la hora de inicio; el
  // otro campo se marca como inválido y apunta a ese mensaje.
  const errorInicio = errores.get('inicio');
  const inicioEnFecha = errorInicio !== undefined && /fecha/i.test(errorInicio);
  // `facilitador` es un solo error de la API: se muestra bajo el campo al que se refiere.
  const errorFacilitador = errores.get('facilitador');
  const facilitadorEnResena = errorFacilitador !== undefined && /reseña/i.test(errorFacilitador);
  const errorInvitadas = errores.get('invitadas');

  return (
    <section>
      <h1>Publicar evento</h1>
      <p className="pantalla-lema">Completa las tres secciones. Los estudiantes de otras universidades verán el evento en el catálogo.</p>
      <form onSubmit={(ev) => void enviar(ev)} noValidate className="formulario formulario-evento">
        <fieldset>
          <legend>Información del evento</legend>
          <Campo
            etiqueta="Título"
            id="titulo"
            value={f.titulo}
            onChange={(e) => cambiar('titulo', e.target.value)}
            maxLength={120}
            error={errores.get('titulo')}
          />
          <Campo
            etiqueta="Descripción"
            id="descripcion"
            error={errores.get('descripcion')}
            control={(props) => (
              <textarea
                {...props}
                className="ui-campo-control"
                rows={4}
                value={f.descripcion}
                onChange={(e) => cambiar('descripcion', e.target.value)}
                maxLength={2000}
              />
            )}
          />
          <Campo
            etiqueta="Nombre del facilitador"
            id="facilitadorNombre"
            value={f.facilitadorNombre}
            onChange={(e) => cambiar('facilitadorNombre', e.target.value)}
            maxLength={80}
            error={facilitadorEnResena ? undefined : errorFacilitador}
          />
          <Campo
            etiqueta="Reseña del facilitador (opcional)"
            id="facilitadorResena"
            error={facilitadorEnResena ? errorFacilitador : undefined}
            control={(props) => (
              <textarea
                {...props}
                className="ui-campo-control"
                rows={2}
                value={f.facilitadorResena}
                onChange={(e) => cambiar('facilitadorResena', e.target.value)}
                maxLength={280}
              />
            )}
          />
        </fieldset>

        <fieldset>
          <legend>Fecha y lugar</legend>
          <p className="ayuda-pantalla">Fecha y horas en hora de Guayaquil.</p>
          <Campo
            etiqueta="Fecha"
            id="fecha"
            type="date"
            value={f.fecha}
            onChange={(e) => cambiar('fecha', e.target.value)}
            error={inicioEnFecha ? errorInicio : undefined}
            control={
              errorInicio !== undefined && !inicioEnFecha
                ? (props) => (
                    <input
                      {...props}
                      className="ui-campo-control"
                      type="date"
                      value={f.fecha}
                      onChange={(e) => cambiar('fecha', e.target.value)}
                      aria-invalid="true"
                      aria-describedby="horaInicio-error"
                    />
                  )
                : undefined
            }
          />
          <Campo
            etiqueta="Hora de inicio"
            id="horaInicio"
            type="time"
            value={f.horaInicio}
            onChange={(e) => cambiar('horaInicio', e.target.value)}
            error={inicioEnFecha ? undefined : errorInicio}
          />
          <Campo
            etiqueta="Hora de fin"
            id="horaFin"
            type="time"
            value={f.horaFin}
            onChange={(e) => cambiar('horaFin', e.target.value)}
            error={errores.get('fin')}
          />
          <Campo
            etiqueta="Modalidad"
            id="modalidad"
            error={errores.get('modalidad')}
            control={(props) => (
              <select {...props} className="ui-campo-control" value={f.modalidad} onChange={(e) => cambiar('modalidad', e.target.value as Modalidad)}>
                {(Object.keys(TEXTO_MODALIDAD) as Modalidad[]).map((m) => (
                  <option key={m} value={m}>
                    {TEXTO_MODALIDAD[m]}
                  </option>
                ))}
              </select>
            )}
          />
          {f.modalidad !== 'VIRTUAL' && (
            <>
              <Campo
                etiqueta="Campus"
                id="sedeCampus"
                value={f.sedeCampus}
                onChange={(e) => cambiar('sedeCampus', e.target.value)}
                maxLength={120}
              />
              <Campo
                etiqueta="Lugar (edificio, aula o punto de encuentro)"
                id="sedeLugar"
                value={f.sedeLugar}
                onChange={(e) => cambiar('sedeLugar', e.target.value)}
                maxLength={200}
                error={errores.get('sede')}
              />
            </>
          )}
          {f.modalidad !== 'PRESENCIAL' && (
            <Campo
              etiqueta="Enlace de acceso (https)"
              id="enlaceAcceso"
              type="url"
              inputMode="url"
              value={f.enlaceAcceso}
              onChange={(e) => cambiar('enlaceAcceso', e.target.value)}
              error={errores.get('enlaceAcceso')}
            />
          )}
          <Campo
            etiqueta="Instrucciones para visitantes"
            id="instrucciones"
            error={errores.get('instrucciones')}
            control={(props) => (
              <textarea
                {...props}
                className="ui-campo-control"
                rows={3}
                value={f.instrucciones}
                onChange={(e) => cambiar('instrucciones', e.target.value)}
                maxLength={1000}
              />
            )}
          />
        </fieldset>

        <fieldset>
          <legend>Inscripción</legend>
          <Campo
            etiqueta="Aforo"
            id="aforo"
            type="number"
            inputMode="numeric"
            min={1}
            max={500}
            value={f.aforo}
            onChange={(e) => cambiar('aforo', e.target.value)}
            error={errores.get('aforo')}
          />
          <Campo
            etiqueta="¿Quién puede reservar?"
            id="politica"
            error={errores.get('politica')}
            control={(props) => (
              <select {...props} className="ui-campo-control" value={f.politica} onChange={(e) => cambiar('politica', e.target.value as Politica)}>
                {(Object.keys(TEXTO_POLITICA) as Politica[]).map((p) => (
                  <option key={p} value={p}>
                    {TEXTO_POLITICA[p]}
                  </option>
                ))}
              </select>
            )}
          />
          {f.politica === 'INVITADAS' && (
            <fieldset className="grupo-invitadas" aria-describedby={errorInvitadas ? 'invitadas-error' : undefined}>
              <legend>Universidades invitadas</legend>
              {otras.map((u) => (
                <label key={u} className="opcion">
                  <input
                    type="checkbox"
                    checked={f.invitadas.includes(u)}
                    onChange={(e) => cambiar('invitadas', e.target.checked ? [...f.invitadas, u] : f.invitadas.filter((x) => x !== u))}
                    aria-describedby={errorInvitadas ? 'invitadas-error' : undefined}
                  />
                  {u}
                </label>
              ))}
              {errorInvitadas && (
                <p id="invitadas-error" className="ui-campo-error">
                  {errorInvitadas}
                </p>
              )}
            </fieldset>
          )}
          <Campo
            etiqueta="Cupo externo (para otras universidades)"
            id="cupoExterno"
            type="number"
            inputMode="numeric"
            min={0}
            value={soloPropia ? '0' : f.cupoExterno}
            disabled={soloPropia}
            onChange={(e) => cambiar('cupoExterno', e.target.value)}
            ayuda={soloPropia ? 'Con inscripción solo para tu universidad, el cupo externo es 0.' : undefined}
            error={errores.get('cupoExterno')}
          />
          <p className="resumen-cupos" aria-live="polite">
            {`Cupo interno resultante: ${internoValido ?? '—'}`}
          </p>
        </fieldset>

        {errorGeneral && <AvisoError mensaje={errorGeneral} />}
        <Boton type="submit" bloque cargando={enviando}>
          {enviando ? 'Publicando…' : 'Publicar evento'}
        </Boton>
      </form>
    </section>
  );
}
