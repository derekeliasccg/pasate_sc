import type { Evento, TipoReserva } from './tipos';

type CuposConfigurados = Pick<Evento, 'aforo' | 'cupoExterno'>;

/** Cupo_Interno = Aforo − Cupo_Externo; solo para Estudiantes_Internos. */
export function cupoInterno(e: CuposConfigurados): number {
  return e.aforo - e.cupoExterno;
}

/** Capacidad de la bolsa que consume cada tipo de reserva; las bolsas no se mezclan (Req. 8.13). */
export function capacidadDeBolsa(e: CuposConfigurados, tipo: TipoReserva): number {
  return tipo === 'INTERNA' ? cupoInterno(e) : e.cupoExterno;
}
