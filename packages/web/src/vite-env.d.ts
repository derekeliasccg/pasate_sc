/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** URL base de la Pasate_API. Por defecto `/api` (proxy de Vite en local). */
  readonly VITE_API_URL?: string;
  /** Adaptador de identidad de la web: `local` (Identidad_Local) o `cognito` (tarea 9.6). */
  readonly VITE_MODO_IDENTIDAD?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
