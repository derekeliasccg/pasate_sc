// Cognito simulado en memoria para las pruebas de los scripts de AWS. No usa red.
// Atiende los comandos del SDK v3 que usan seed, reset y smoke:
// AdminCreateUser, AdminSetUserPassword, AdminGetUser, ListUsers, AdminDeleteUser e
// InitiateAuth/RespondToAuthChallenge con SRP (lado servidor: S = (A·vᵘ)ᵇ mod N).
// Como en un User Pool con `signInAliases: { email: true }`, el `Username` interno es el `sub`
// y el correo funciona como alias.
import { randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import {
  AdminCreateUserCommand,
  AdminDeleteUserCommand,
  AdminGetUserCommand,
  AdminSetUserPasswordCommand,
  InitiateAuthCommand,
  ListUsersCommand,
  RespondToAuthChallengeCommand,
} from '@aws-sdk/client-cognito-identity-provider';
import { calcularU, calcularX, firmaReto, G, hexConSigno, hkdf, K, N, potenciaModular } from '../../lib/srp';

export interface UsuarioFalso {
  sub: string;
  correo: string;
  atributos: Record<string, string>;
  contrasena?: string;
  permanente?: boolean;
}

interface RetoPendiente {
  usuario: UsuarioFalso;
  A: bigint;
  b: bigint;
  B: bigint;
  v: bigint;
  salt: string;
  bloque: string;
}

const errorCognito = (name: string, message: string) => Object.assign(new Error(message), { name });

export class CognitoFalso {
  readonly usuarios = new Map<string, UsuarioFalso>();
  readonly llamadas: Array<{ comando: string; input: Record<string, any> }> = [];
  private readonly retos = new Map<string, RetoPendiente>();

  constructor(
    readonly userPoolId: string,
    readonly clientId: string,
  ) {}

  /** Simula una Cuenta creada por registro (autoservicio). */
  registrar(correo: string, contrasena?: string): UsuarioFalso {
    const u: UsuarioFalso = { sub: randomUUID(), correo: correo.toLowerCase(), atributos: { email: correo.toLowerCase() }, contrasena, permanente: true };
    this.usuarios.set(u.sub, u);
    return u;
  }

  private buscar(username: string): UsuarioFalso | undefined {
    const n = username.toLowerCase();
    return this.usuarios.get(username) ?? [...this.usuarios.values()].find((u) => u.correo === n);
  }

  private exigirPool(input: Record<string, any>): void {
    if (input.UserPoolId !== this.userPoolId) throw errorCognito('ResourceNotFoundException', 'User pool does not exist.');
  }

  async send(comando: unknown): Promise<unknown> {
    const c = comando as { input: Record<string, any> };
    this.llamadas.push({ comando: (comando as object).constructor.name, input: c.input });
    const input = c.input;

    if (comando instanceof AdminCreateUserCommand) {
      this.exigirPool(input);
      if (this.buscar(input.Username)) throw errorCognito('UsernameExistsException', 'An account with the given email already exists.');
      const atributos = Object.fromEntries((input.UserAttributes ?? []).map((a: { Name: string; Value: string }) => [a.Name, a.Value]));
      const u: UsuarioFalso = { sub: randomUUID(), correo: String(input.Username).toLowerCase(), atributos };
      this.usuarios.set(u.sub, u);
      return { User: { Username: u.sub } };
    }
    if (comando instanceof AdminSetUserPasswordCommand) {
      this.exigirPool(input);
      const u = this.buscar(input.Username);
      if (!u) throw errorCognito('UserNotFoundException', 'User does not exist.');
      u.contrasena = input.Password;
      u.permanente = input.Permanent === true;
      return {};
    }
    if (comando instanceof AdminGetUserCommand) {
      this.exigirPool(input);
      const u = this.buscar(input.Username);
      if (!u) throw errorCognito('UserNotFoundException', 'User does not exist.');
      return {
        Username: u.sub,
        UserAttributes: [{ Name: 'sub', Value: u.sub }, ...Object.entries(u.atributos).map(([Name, Value]) => ({ Name, Value }))],
      };
    }
    if (comando instanceof ListUsersCommand) {
      this.exigirPool(input);
      const todos = [...this.usuarios.values()];
      const desde = Number(input.PaginationToken ?? 0);
      const limite = Number(input.Limit ?? 60);
      const pagina = todos.slice(desde, desde + limite);
      const siguiente = desde + limite < todos.length ? String(desde + limite) : undefined;
      return {
        Users: pagina.map((u) => ({ Username: u.sub, Attributes: [{ Name: 'email', Value: u.correo }] })),
        ...(siguiente ? { PaginationToken: siguiente } : {}),
      };
    }
    if (comando instanceof AdminDeleteUserCommand) {
      this.exigirPool(input);
      if (!this.usuarios.delete(input.Username)) throw errorCognito('UserNotFoundException', 'User does not exist.');
      return {};
    }
    if (comando instanceof InitiateAuthCommand) {
      if (input.ClientId !== this.clientId || input.AuthFlow !== 'USER_SRP_AUTH') {
        throw errorCognito('InvalidParameterException', 'Flujo no admitido por el cliente.');
      }
      const u = this.buscar(String(input.AuthParameters?.USERNAME ?? ''));
      if (!u?.contrasena || !u.permanente) throw errorCognito('NotAuthorizedException', 'Incorrect username or password.');
      const nombrePool = this.userPoolId.split('_')[1] ?? '';
      const salt = randomBytes(16).toString('hex');
      const v = potenciaModular(G, calcularX(nombrePool, u.sub, u.contrasena, BigInt(`0x${salt}`)), N);
      const b = BigInt(`0x${randomBytes(128).toString('hex')}`);
      const B = (K * v + potenciaModular(G, b, N)) % N;
      const sesion = randomUUID();
      const bloque = randomBytes(48).toString('base64');
      this.retos.set(sesion, { usuario: u, A: BigInt(`0x${input.AuthParameters.SRP_A}`), b, B, v, salt, bloque });
      return {
        ChallengeName: 'PASSWORD_VERIFIER',
        Session: sesion,
        ChallengeParameters: { SALT: salt, SRP_B: B.toString(16), SECRET_BLOCK: bloque, USER_ID_FOR_SRP: u.sub, USERNAME: u.sub },
      };
    }
    if (comando instanceof RespondToAuthChallengeCommand) {
      const reto = this.retos.get(String(input.Session));
      this.retos.delete(String(input.Session));
      const r = input.ChallengeResponses ?? {};
      if (!reto || input.ChallengeName !== 'PASSWORD_VERIFIER' || r.USERNAME !== reto.usuario.sub || r.PASSWORD_CLAIM_SECRET_BLOCK !== reto.bloque) {
        throw errorCognito('NotAuthorizedException', 'Incorrect username or password.');
      }
      const nombrePool = this.userPoolId.split('_')[1] ?? '';
      const u = calcularU(reto.A, reto.B);
      const S = potenciaModular(reto.A * potenciaModular(reto.v, u, N), reto.b, N);
      const clave = hkdf(Buffer.from(hexConSigno(S), 'hex'), Buffer.from(hexConSigno(u), 'hex'));
      const esperada = Buffer.from(firmaReto(clave, nombrePool, reto.usuario.sub, reto.bloque, String(r.TIMESTAMP)), 'base64');
      const recibida = Buffer.from(String(r.PASSWORD_CLAIM_SIGNATURE ?? ''), 'base64');
      if (esperada.length !== recibida.length || !timingSafeEqual(esperada, recibida)) {
        throw errorCognito('NotAuthorizedException', 'Incorrect username or password.');
      }
      return { AuthenticationResult: { AccessToken: `token-${reto.usuario.sub}` } };
    }
    throw new Error(`CognitoFalso no admite ${(comando as object).constructor.name}.`);
  }
}
