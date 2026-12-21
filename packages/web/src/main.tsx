import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router';
import { crearClienteApi } from './api/cliente';
import { RutasApp } from './App';
import { crearClienteAuth } from './auth';
import { API_URL, MODO_IDENTIDAD } from './config';
import { ProveedorSesion, type Servicios } from './sesion/Sesion';
import './estilos.css';

const auth = crearClienteAuth(MODO_IDENTIDAD, API_URL);
const servicios: Servicios = { auth, api: crearClienteApi({ baseUrl: API_URL, auth }) };

const raiz = document.getElementById('raiz');
if (!raiz) throw new Error('Falta el elemento #raiz en index.html.');

createRoot(raiz).render(
  <StrictMode>
    <ProveedorSesion servicios={servicios}>
      <BrowserRouter>
        <RutasApp />
      </BrowserRouter>
    </ProveedorSesion>
  </StrictMode>,
);
