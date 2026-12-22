// Prueba de humo de la síntesis de PasateStack. Las aserciones detalladas son la tarea 9.5.
// Se omite el empaquetado con esbuild (`aws:cdk:bundling-stacks: []`) para que la prueba sea
// rápida; `npm run synth -w @pasate/infra` sí empaqueta las funciones.
import { App } from 'aws-cdk-lib';
import { Template } from 'aws-cdk-lib/assertions';
import { describe, expect, it } from 'vitest';
import { CORREO_MARCADOR, leerConfiguracion } from '../lib/configuracion';
import { PasateStack } from '../lib/pasate-stack';

function sintetizar(): Template {
  const app = new App({ context: { 'aws:cdk:bundling-stacks': [] } });
  const pila = new PasateStack(app, 'PasateStack', {
    env: { region: 'us-east-1' },
    entorno: 'prueba',
    alertEmail: CORREO_MARCADOR,
    presupuestoUsd: 5,
  });
  return Template.fromStack(pila);
}

describe('PasateStack (humo)', () => {
  it('R16.1 sintetiza la tabla, el User Pool, 3 funciones, la HTTP API y la app de Amplify', () => {
    const t = sintetizar();
    t.resourceCountIs('AWS::DynamoDB::GlobalTable', 1);
    t.resourceCountIs('AWS::Cognito::UserPool', 1);
    t.resourceCountIs('AWS::Cognito::UserPoolClient', 1);
    t.resourceCountIs('AWS::Lambda::Function', 3);
    t.resourceCountIs('AWS::ApiGatewayV2::Api', 1);
    t.resourceCountIs('AWS::Amplify::App', 1);
    t.resourceCountIs('AWS::Amplify::Branch', 1);
  });
});

describe('leerConfiguracion', () => {
  const contexto = (valores: Record<string, unknown>) => ({ tryGetContext: (c: string) => valores[c] });

  it('R16.12 usa entorno demo, 5 USD y el marcador de correo por defecto', () => {
    expect(leerConfiguracion(contexto({}))).toEqual({
      entorno: 'demo',
      alertEmail: CORREO_MARCADOR,
      alertEmailEsMarcador: true,
      presupuestoUsd: 5,
    });
  });

  it('R16.13 exige alertEmail al desplegar y valida su formato', () => {
    expect(() => leerConfiguracion(contexto({ exigirAlertEmail: 'true' }))).toThrow(/alertEmail/);
    expect(() => leerConfiguracion(contexto({ alertEmail: 'no-es-correo' }))).toThrow(/formato/);
    expect(leerConfiguracion(contexto({ alertEmail: 'equipo@example.com', presupuestoUsd: '3' }))).toMatchObject({
      alertEmail: 'equipo@example.com',
      alertEmailEsMarcador: false,
      presupuestoUsd: 3,
    });
  });

  it('R16.12 rechaza un presupuesto no positivo', () => {
    expect(() => leerConfiguracion(contexto({ presupuestoUsd: '0' }))).toThrow(/presupuestoUsd/);
    expect(() => leerConfiguracion(contexto({ presupuestoUsd: 'cinco' }))).toThrow(/presupuestoUsd/);
  });
});
