// Logs JSON de la Pasate_API (Req. 16.10, 20.5).
// El tipo `EntradaLog` solo admite campos sin datos personales: nunca tokens, contraseñas,
// correos ni nombres. El `sub` se registra como hash SHA-256 truncado.
import { createHash } from 'node:crypto';

export type EntradaLog =
  | {
      nivel: 'info' | 'warn' | 'error';
      evento: 'solicitud';
      idSolicitud: string;
      metodo: string;
      /**
       * Plantilla de la ruta (p. ej. `/eventos/:id`) o `NO_ENCONTRADA`. Nunca la ruta literal:
       * sus segmentos pueden traer datos personales que el cliente puso por error.
       */
      ruta: string;
      estado: number;
      duracionMs: number;
      codigo?: string;
      subHash?: string;
    }
  | {
      nivel: 'error';
      evento: 'excepcion';
      idSolicitud: string;
      /** Solo el nombre del error (p. ej. `TypeError`); el mensaje puede contener datos. */
      tipoError: string;
    }
  | {
      /** Disparadores de Cognito: nunca el correo ni los nombres, solo el resultado. */
      nivel: 'info' | 'warn' | 'error';
      evento: 'disparador';
      disparador: 'PRE_REGISTRO' | 'POST_CONFIRMACION';
      /** `triggerSource` de Cognito (p. ej. `PreSignUp_SignUp`). */
      origen: string;
      /** Código del resultado (p. ej. `ADMITIDO`, `DOMINIO_NO_PERMITIDO`, `CREADA`). */
      resultado: string;
      subHash?: string;
      /** Solo el nombre del error, si lo hubo. */
      tipoError?: string;
    };

export type Logger = (entrada: EntradaLog) => void;

/** Logger que escribe una línea JSON por entrada (CloudWatch en Lambda, consola en local). */
export function crearLoggerJson(escribir: (linea: string) => void = (linea) => console.log(linea)): Logger {
  return (entrada) => escribir(JSON.stringify(entrada));
}

/** Etiqueta fija de los logs para solicitudes que no coinciden con ninguna ruta. */
export const RUTA_NO_ENCONTRADA = 'NO_ENCONTRADA';

/** Hash SHA-256 truncado del `sub`, para relacionar solicitudes sin registrar el identificador. */
export function hashSub(sub: string): string {
  return createHash('sha256').update(sub).digest('hex').slice(0, 16);
}
