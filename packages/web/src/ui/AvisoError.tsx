// Aviso de error (Req. 14.1, 15.2): `role="alert"`, texto con el problema y la salida, icono que
// refuerza sin sustituir al texto. Misma interfaz que el aviso anterior de componentes/Rutas.tsx.
import { Boton } from './Boton';
import { Icono } from './Icono';

export interface AvisoErrorProps {
  mensaje: string;
  /** Si se pasa, muestra el botón "Reintentar". */
  alReintentar?: () => void;
  /** Identificador de la solicitud para soporte (Respuesta_Error.idSolicitud). */
  idSolicitud?: string;
}

export function AvisoError({ mensaje, alReintentar, idSolicitud }: AvisoErrorProps) {
  return (
    <div className="ui-aviso-error" role="alert">
      <Icono nombre="alerta" />
      <div className="ui-aviso-error-cuerpo">
        <p className="ui-aviso-error-mensaje">{mensaje}</p>
        {idSolicitud && <p className="ui-aviso-error-ref">Referencia: {idSolicitud}</p>}
        {alReintentar && (
          <Boton variante="secundario" onClick={alReintentar}>
            Reintentar
          </Boton>
        )}
      </div>
    </div>
  );
}