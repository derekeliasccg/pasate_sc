// Avatar con las iniciales de la persona; el color de la Universidad solo decora (Req. 14.2).
import type { Universidad } from '@pasate/core';
import { clases } from './clases';
import { PRESENTACION_UNIVERSIDAD } from './universidades';

/** "Ana María Pérez" → "AM"; una sola palabra → su inicial; vacío → "?". */
export function iniciales(nombre: string): string {
  const palabras = nombre.trim().split(/\s+/).filter(Boolean);
  if (palabras.length === 0) return '?';
  const letras = palabras.slice(0, 2).map((p) => Array.from(p)[0] ?? '');
  return letras.join('').toLocaleUpperCase('es');
}

export interface AvatarInicialesProps {
  nombre: string;
  universidad?: Universidad;
  tamano?: 'sm' | 'md' | 'lg';
  /** Si el nombre ya aparece al lado, el avatar se oculta a los lectores de pantalla. */
  decorativo?: boolean;
}

export function AvatarIniciales({ nombre, universidad, tamano = 'md', decorativo = false }: AvatarInicialesProps) {
  const clase = clases('ui-avatar', `ui-avatar-${tamano}`, universidad && PRESENTACION_UNIVERSIDAD[universidad].clase);
  if (decorativo) {
    return (
      <span className={clase} aria-hidden="true">
        {iniciales(nombre)}
      </span>
    );
  }
  return (
    <span className={clase} role="img" aria-label={nombre}>
      {iniciales(nombre)}
    </span>
  );
}