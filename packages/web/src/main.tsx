import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router';
import { crearClienteApi } from './api/cliente';
import { RutasApp } from './App';
import { crearClienteAuth } from './auth';
import { leerConfiguracion, type ConfigWeb } from './config';
import { ProveedorSesion, type Servicios } from './sesion/Sesion';
import './estilos/tokens.css';
import './estilos/base.css';
import './estilos/logo.css';
import './estilos/componentes.css';
import './estilos/marco.css';
import './estilos/pantallas.css';
import './estilos/organizador.css';


const raiz = document.getElementById('raiz');
if (!raiz) throw new Error('Falta el elemento #raiz en index.html.');

let config: ConfigWeb;
try {
  config = leerConfiguracion(import.meta.env);
} catch (e) {
  // Error de build (variables VITE_* faltantes): se muestra en la página y en la consola.
  raiz.textContent = e instanceof Error ? e.message : String(e);
  throw e;
}

const auth = crearClienteAuth(config);
const servicios: Servicios = { auth, api: crearClienteApi({ baseUrl: config.apiUrl, auth }) };

createRoot(raiz).render(
  <StrictMode>
    <ProveedorSesion servicios={servicios}>
      <BrowserRouter>
        <RutasApp />
      </BrowserRouter>
    </ProveedorSesion>
  </StrictMode>,
);
