// /ingresar: inicio de sesión. El mensaje de error es el genérico de la API (Req. 1.2).
// Tras iniciar sesión se abre `?destino=` (Req. 7.12) solo si `sanitizarDestino` lo acepta como
// ruta interna; si no, el Catálogo (Req. 7.13). La navegación es siempre del router, nunca
// `window.location`, así que un destino externo no puede sacar al usuario de la Pasate_Web.
import { useState, type FormEvent } from 'react';
import { Navigate, useNavigate, useSearchParams } from 'react-router';
import { sanitizarDestino } from '@pasate/core';
import { useSesion } from '../sesion/Sesion';

const INICIO = '/catalogo';

/** Ruta a abrir tras el inicio de sesión. La raíz y /ingresar llevan al Catálogo. */
function rutaTrasIngresar(destino: string | null): string {
  const ruta = sanitizarDestino(destino);
  if (ruta === '/' || /^\/ingresar(?:[/?#]|$)/.test(ruta)) return INICIO;
  return ruta;
}

export function Ingresar() {
  const { estado, iniciarSesion } = useSesion();
  const navegar = useNavigate();
  const [params] = useSearchParams();
  const destino = rutaTrasIngresar(params.get('destino'));
  const [correo, setCorreo] = useState('');
  const [contrasena, setContrasena] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);

  if (estado.tipo === 'activa') return <Navigate to={destino} replace />;

  async function enviar(ev: FormEvent<HTMLFormElement>) {
    ev.preventDefault();
    setEnviando(true);
    setError(null);
    const r = await iniciarSesion(correo, contrasena);
    setEnviando(false);
    if (r.ok) navegar(destino, { replace: true });
    else setError(r.error.mensaje);
  }

  return (
    <main className="contenedor contenedor-estrecho">
      <h1>
        Pásate <span className="insignia">Demo</span>
      </h1>
      <p>Talleres entre ESPOL, UG y UCSG. Esta es una demostración: usa una cuenta demo.</p>
      <form onSubmit={(ev) => void enviar(ev)} noValidate className="formulario">
        <div className="campo">
          <label htmlFor="correo">Correo</label>
          <input
            id="correo"
            type="email"
            autoComplete="username"
            value={correo}
            onChange={(e) => setCorreo(e.target.value)}
            required
          />
        </div>
        <div className="campo">
          <label htmlFor="contrasena">Contraseña</label>
          <input
            id="contrasena"
            type="password"
            autoComplete="current-password"
            value={contrasena}
            onChange={(e) => setContrasena(e.target.value)}
            required
          />
        </div>
        {error && (
          <p className="aviso aviso-error" role="alert">
            {error}
          </p>
        )}
        <button type="submit" disabled={enviando}>
          {enviando ? 'Ingresando…' : 'Ingresar'}
        </button>
      </form>
    </main>
  );
}
