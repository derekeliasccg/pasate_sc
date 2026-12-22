// Navegación por Rol (Req. 1.7, 1.8): barra inferior en móvil y superior desde 768 px. El Rol sale
// de `GET /yo` (Req. 1.9).
//
// Decisión de alcance de la entrega: Clubes, Indicadores y Mi club (Req. 5 y 13) quedan fuera, así
// que no hay destinos ni pantallas para ellos. Ver la nota de alcance de la web en design.md.
import type { Rol } from '@pasate/core';
import { BarraNav, type DestinoNav } from '../ui';

/** La ficha de un evento (`/eventos/:id`) cuenta como parte del Catálogo. */
const enCatalogo = (ruta: string) => ruta === '/catalogo' || ruta.startsWith('/eventos/');
/** El panel de un evento (`/org/eventos/:id`) cuenta como parte de Mis eventos, no de Publicar. */
const enMisEventos = (ruta: string) => ruta.startsWith('/org/eventos') && ruta !== '/org/eventos/nuevo';

export const MENU_POR_ROL: Readonly<Record<Rol, readonly DestinoNav[]>> = {
  ESTUDIANTE: [
    { etiqueta: 'Catálogo', ruta: '/catalogo', icono: 'catalogo', activoEn: enCatalogo },
    { etiqueta: 'Mis reservas', ruta: '/mis-reservas', icono: 'reservas' },
    { etiqueta: 'Mi perfil', ruta: '/perfil', icono: 'perfil' },
  ],
  ORGANIZADOR: [
    { etiqueta: 'Mis eventos', ruta: '/org/eventos', icono: 'reservas', activoEn: enMisEventos },
    { etiqueta: 'Publicar evento', ruta: '/org/eventos/nuevo', icono: 'evento' },
    { etiqueta: 'Catálogo', ruta: '/catalogo', icono: 'catalogo', activoEn: enCatalogo },
    { etiqueta: 'Mi perfil', ruta: '/perfil', icono: 'perfil' },
  ],
};

/** Pantalla de inicio de cada interfaz: a donde lleva "Ir a mi interfaz". */
export const INICIO_POR_ROL: Readonly<Record<Rol, { ruta: string; texto: string }>> = {
  ESTUDIANTE: { ruta: '/catalogo', texto: 'Ir al catálogo' },
  ORGANIZADOR: { ruta: '/org/eventos', texto: 'Ir a Mis eventos' },
};

export function Navegacion({ rol }: { rol: Rol }) {
  return <BarraNav destinos={MENU_POR_ROL[rol]} />;
}
