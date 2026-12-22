// Colores de plataforma por Universidad (Req. 14.2): no son los institucionales. El nombre siempre
// va en texto; el color y el punto solo refuerzan (Req. 14.7). Los valores están en tokens.css.
import type { Universidad } from '@pasate/core';

export const PRESENTACION_UNIVERSIDAD: Readonly<Record<Universidad, { nombre: string; clase: string }>> = {
  ESPOL: { nombre: 'ESPOL', clase: 'ui-univ-espol' },
  UG: { nombre: 'UG', clase: 'ui-univ-ug' },
  UCSG: { nombre: 'UCSG', clase: 'ui-univ-ucsg' },
};