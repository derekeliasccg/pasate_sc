/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** URL base de la Pasate_API. Por defecto `/api` (proxy de Vite en local); absoluta en modo cognito. */
  readonly VITE_API_URL?: string;
  /** Adaptador de identidad de la web: `local` (Identidad_Local) o `cognito` (AWS). */
  readonly VITE_MODO_IDENTIDAD?: string;
  /** Solo en modo cognito: salidas `UserPoolId`, `UserPoolClientId` y `Region` de PasateStack. */
  readonly VITE_COGNITO_USER_POOL_ID?: string;
  readonly VITE_COGNITO_CLIENT_ID?: string;
  readonly VITE_COGNITO_REGION?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
