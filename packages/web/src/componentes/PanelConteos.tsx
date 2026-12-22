// Conteos del Panel_Organizador para un evento o para el resumen del club (Req. 12.1–12.3, 12.8).
// - Tres valores externos separados y rotulados, cada uno con una línea que lo define y un acento
//   propio para que no se confundan: ofrecidos, reservas y asistencias (Req. 12.1).
// - Desglose por Universidad del estudiante, solo de externas, con una fila de total (Req. 12.2, 12.7).
// - Las internas van en un bloque aparte, rotulado como interno, que no se suma a los externos (Req. 12.3).
// La API calcula los conteos desde las Reservas guardadas; aquí solo se muestran.
import { useId } from 'react';
import { UNIVERSIDADES, type Universidad } from '@pasate/core';
import type { ConteosApi } from '../api/tipos';
import { Aviso, EtiquetaUniversidad, Tarjeta } from '../ui';

export interface PropsPanelConteos {
  titulo: string;
  conteos: ConteosApi;
  /**
   * Universidad_Anfitriona de los eventos. Se omite del desglose externo porque sus estudiantes
   * siempre son internos (su fila sería siempre 0).
   */
  universidadAnfitriona?: Universidad;
  /** Los conteos pueden no reflejar la última marca de Asistencia hasta releerlos. */
  pendiente?: boolean;
}

const CIFRAS_EXTERNAS = [
  {
    clave: 'ofrecidos',
    rotulo: 'Cupos externos ofrecidos',
    definicion: 'Cupos habilitados para estudiantes de otras universidades.',
    acento: 'cifra-ofrecidos',
  },
  {
    clave: 'reservasExternas',
    rotulo: 'Reservas externas',
    definicion: 'Estudiantes de otras universidades que reservaron.',
    acento: 'cifra-reservas',
  },
  {
    clave: 'asistenciasExternas',
    rotulo: 'Asistencias externas',
    definicion: 'Estudiantes de otras universidades que asistieron.',
    acento: 'cifra-asistencias',
  },
] as const;

export function PanelConteos({ titulo, conteos, universidadAnfitriona, pendiente = false }: PropsPanelConteos) {
  const idTitulo = useId();
  const idExterno = useId();
  const idInterno = useId();
  const visitantes = UNIVERSIDADES.filter((u) => u !== universidadAnfitriona);
  return (
    <section className="panel-conteos" aria-labelledby={idTitulo}>
      <h2 id={idTitulo}>{titulo}</h2>
      {pendiente && (
        <Aviso tono="aviso">
          <p>Pendiente de actualizar: estas cifras pueden no incluir la última marca de asistencia.</p>
        </Aviso>
      )}

      <Tarjeta como="section" className="bloque-externo" aria-labelledby={idExterno}>
        <h3 id={idExterno}>Estudiantes de otras universidades (externos)</h3>
        <ul className="cifras">
          {CIFRAS_EXTERNAS.map((c) => (
            <li key={c.clave} className={`cifra ${c.acento}`}>
              <span className="cifra-rotulo">{c.rotulo}</span>
              <span className="cifra-valor">{conteos[c.clave]}</span>
              <span className="cifra-definicion">{c.definicion}</span>
            </li>
          ))}
        </ul>

        <div className="tabla-desplazable">
          <table className="tabla">
            <caption>Desglose por universidad del estudiante (solo externos)</caption>
            <thead>
              <tr>
                <th scope="col">Universidad</th>
                <th scope="col">Reservas</th>
                <th scope="col">Asistencias</th>
              </tr>
            </thead>
            <tbody>
              {visitantes.map((u) => (
                <tr key={u}>
                  <th scope="row">
                    <EtiquetaUniversidad universidad={u} />
                  </th>
                  <td>{conteos.porUniversidad[u].reservas}</td>
                  <td>{conteos.porUniversidad[u].asistencias}</td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr>
                <th scope="row">Total externos</th>
                <td>{conteos.reservasExternas}</td>
                <td>{conteos.asistenciasExternas}</td>
              </tr>
            </tfoot>
          </table>
        </div>
      </Tarjeta>

      <Tarjeta como="section" hundida className="bloque-interno" aria-labelledby={idInterno}>
        <h3 id={idInterno}>Estudiantes de tu universidad (internos)</h3>
        <p className="ayuda-pantalla">Estas cifras van aparte y no se suman a las externas.</p>
        <ul className="cifras">
          <li className="cifra cifra-interna">
            <span className="cifra-rotulo">Reservas internas</span>
            <span className="cifra-valor">{conteos.internas.reservas}</span>
          </li>
          <li className="cifra cifra-interna">
            <span className="cifra-rotulo">Asistencias internas</span>
            <span className="cifra-valor">{conteos.internas.asistencias}</span>
          </li>
        </ul>
      </Tarjeta>
    </section>
  );
}
