// /ingresar: inicio de sesión. El mensaje de error es el genérico de la API (Req. 1.2).
// Tras iniciar sesión se abre `?destino=` (Req. 7.12) solo si `sanitizarDestino` lo acepta como
// ruta interna; si no, el Catálogo (Req. 7.13). La navegación es siempre del router, nunca
// `window.location`, así que un destino externo no puede sacar al usuario de la Pasate_Web.
// Las cuentas demo no se imprimen en pantalla: se consultan en el README.
import { useState, type FormEvent } from 'react';
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router';
import { consultaDestino, rutaTrasIngresar } from '../sesion/destino';
import { useSesion } from '../sesion/Sesion';
import { Aviso, AvisoError, Boton, Campo, Insignia, Logo } from '../ui';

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
    <main className="pagina acceso">
      <div className="acceso-marca">
        <Logo animado className="ui-logo-grande" />
        <Insignia />
      </div>
      <h1>Ingresa a tu cuenta</h1>
      <p className="acceso-lema">Talleres de ESPOL, UG y UCSG abiertos a estudiantes de las tres universidades.</p>
      <Aviso role="note" tono="info">
        Pásate es una demostración con datos ficticios. Ingresa con una cuenta demo o crea la tuya con un correo de dominio demo.
      </Aviso>
      <form onSubmit={(ev) => void enviar(ev)} noValidate className="formulario">
        <Campo
          etiqueta="Correo"
          type="email"
          autoComplete="username"
          value={correo}
          onChange={(e) => setCorreo(e.target.value)}
          aria-required="true"
        />
        <Campo
          etiqueta="Contraseña"
          type="password"
          autoComplete="current-password"
          value={contrasena}
          onChange={(e) => setContrasena(e.target.value)}
          aria-required="true"
        />
        {error && <AvisoError mensaje={error} />}
        <Boton type="submit" bloque cargando={enviando}>
          {enviando ? 'Ingresando…' : 'Ingresar'}
        </Boton>
      </form>
      <p className="acceso-pie">
        ¿Eres estudiante y no tienes cuenta? <Link className="enlace-tactil" to={`/registro${consultaDestino(params.get('destino'))}`}>Crea tu cuenta</Link>
      </p>
    </main>
  );
}
