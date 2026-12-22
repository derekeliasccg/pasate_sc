// Estado de carga genérico con esqueleto (Req. 14.3). Las pantallas con una forma propia (tarjetas,
// tabla) usan sus esqueletos; este sirve para la sesión y para detalles sin forma fija.
import { Esqueleto } from '../ui';

export function Cargando({ texto = 'Cargando…' }: { texto?: string }) {
  return (
    <div className="cargando">
      <Esqueleto forma="titulo" />
      <Esqueleto forma="texto" lineas={3} etiqueta={texto} />
      <Esqueleto forma="bloque" />
    </div>
  );
}
