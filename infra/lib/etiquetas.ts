// Etiquetas comunes de la Infraestructura_AWS (Req. 16.14). Se aplican sobre la App en
// `bin/pasate.ts` y en las pruebas de aserciones, para que ambas sinteticen lo mismo.
import { Tags } from 'aws-cdk-lib';
import type { IConstruct } from 'constructs';

export const ETIQUETA_PROYECTO = 'Pasate';

/** Agrega `Proyecto=Pasate` y `Entorno=<entorno>` a todos los recursos etiquetables bajo `ambito`. */
export function aplicarEtiquetas(ambito: IConstruct, entorno: string): void {
  Tags.of(ambito).add('Proyecto', ETIQUETA_PROYECTO);
  Tags.of(ambito).add('Entorno', entorno);
}
