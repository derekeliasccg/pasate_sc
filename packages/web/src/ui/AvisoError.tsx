// Aviso de error (Req. 14.1, 15.2): `role="alert"`, texto con el problema y la salida, icono que
// refuerza sin sustituir al texto.
import type { ReactNode } from 'react';
import { Boton } from './Boton';
import { Icono } from './Icono';

export interface AvisoErrorProps {
  /** Permite que un control lo cite con ria-describedby. */
  id?: string;
  mensaje: string;
  /** Si se pasa, muestra el botón "Reintentar". */
  alReintentar?: () => void;
  /** Identificador de la solicitud para soporte (Respuesta_Error.idSolicitud). */
  idSolicitud?: string;
  /** Otra salida (p. ej. un enlace) junto al mensaje. */
  children?: ReactNode;
}

export function AvisoError({ id, mensaje, alReintentar, idSolicitud, children }: AvisoErrorProps) {
  return (
    <div id={id} className="ui-aviso-error" role="alert">
      <Icono nombre="alerta" />
      <div className="ui-aviso-error-cuerpo">
        <p className="ui-aviso-error-mensaje">{mensaje}</p>
        {idSolicitud && <p className="ui-aviso-error-ref">Referencia: {idSolicitud}</p>}
        {alReintentar && (
          <Boton variante="secundario" onClick={alReintentar}>
            Reintentar
          </Boton>
        )}
        {children}
      </div>
    </div>
  );
}