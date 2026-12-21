// Navegación básica por Rol (Req. 1.7, 1.8). El Rol sale de `GET /yo` (Req. 1.9).
// La barra inferior móvil y el Sistema_Visual completos llegan en la tarea 12.2.
import { NavLink } from 'react-router';
import type { Rol } from '@pasate/core';

export interface ItemMenu {
  etiqueta: string;
  ruta: string;
}

export const MENU_POR_ROL: Readonly<Record<Rol, readonly ItemMenu[]>> = {
  ESTUDIANTE: [
    { etiqueta: 'Catálogo', ruta: '/catalogo' },
    { etiqueta: 'Mis reservas', ruta: '/mis-reservas' },
    { etiqueta: 'Clubes', ruta: '/clubes' },
    { etiqueta: 'Indicadores', ruta: '/indicadores' },
    { etiqueta: 'Mi perfil', ruta: '/perfil' },
  ],
  ORGANIZADOR: [
    { etiqueta: 'Mis eventos', ruta: '/org/eventos' },
    { etiqueta: 'Publicar evento', ruta: '/org/eventos/nuevo' },
    { etiqueta: 'Mi club', ruta: '/org/club' },
    { etiqueta: 'Catálogo', ruta: '/catalogo' },
    { etiqueta: 'Indicadores', ruta: '/indicadores' },
    { etiqueta: 'Mi perfil', ruta: '/perfil' },
  ],
};

export function Navegacion({ rol }: { rol: Rol }) {
  return (
    <nav aria-label="Principal" className="nav">
      <ul>
        {MENU_POR_ROL[rol].map((item) => (
          <li key={item.ruta}>
            <NavLink to={item.ruta} end>
              {item.etiqueta}
            </NavLink>
          </li>
        ))}
      </ul>
    </nav>
  );
}
