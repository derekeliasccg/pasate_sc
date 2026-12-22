// Tipos mínimos de los eventos de Cognito que usan los disparadores. Solo los campos que se leen
// o escriben, para no añadir `@types/aws-lambda` como dependencia.

interface EventoCognitoBase {
  version: string;
  region: string;
  userPoolId: string;
  userName: string;
  callerContext: { awsSdkVersion: string; clientId: string };
  /** p. ej. `PreSignUp_SignUp`, `PreSignUp_AdminCreateUser`, `PostConfirmation_ConfirmSignUp`. */
  triggerSource: string;
}

export interface EventoPreRegistro extends EventoCognitoBase {
  request: {
    userAttributes: Record<string, string | undefined>;
    validationData?: Record<string, string>;
    clientMetadata?: Record<string, string>;
  };
  response: {
    autoConfirmUser: boolean;
    autoVerifyEmail: boolean;
    autoVerifyPhone: boolean;
  };
}

export interface EventoPostConfirmacion extends EventoCognitoBase {
  request: {
    userAttributes: Record<string, string | undefined>;
    clientMetadata?: Record<string, string>;
  };
  response: Record<string, never>;
}
