// Catálogo: qué eventos se muestran y en qué orden (Req. 7.2, 7.4). Funciones puras.
import { UNIVERSIDADES, type Evento, type Universidad } from './tipos';

/** `true` si el valor es exactamente una de las Universidades (ESPOL, UG, UCSG). */
export function esUniversidad(valor: unknown): valor is Universidad {
  return typeof valor === 'string' && (UNIVERSIDADES as readonly string[]).includes(valor);
}

type EventoCatalogo = Pick<Evento, 'id' | 'inicio' | 'fin' | 'universidadAnfitriona'>;

/** Comparación por unidades de código: igual en cualquier entorno, sin depender del locale. */
const compararId = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/**
 * Eventos vigentes del Catalogo: los que terminan después de `ahora` (un evento con `fin === ahora`
 * ya terminó) y, si hay filtro, los de esa Universidad_Anfitriona. Orden por `inicio` ascendente,
 * con desempate por `id` para que el orden sea estable. No modifica la lista recibida.
 */
export function filtrarCatalogo<T extends EventoCatalogo>(eventos: readonly T[], ahora: Date, universidad?: Universidad): T[] {
  const momento = ahora.getTime();
  return eventos
    .filter((e) => e.fin.getTime() > momento && (universidad === undefined || e.universidadAnfitriona === universidad))
    .sort((a, b) => a.inicio.getTime() - b.inicio.getTime() || compararId(a.id, b.id));
}
