// Utilidades de línea de comandos para seed y reset. Nunca imprimen la contraseña.

export type Destino = 'local' | 'aws';

/** Lee `--destino local|aws` (o `--destino=local`). Lanza con un mensaje claro si falta o no es válido. */
export function leerDestino(argv: readonly string[]): Destino {
  let valor: string | undefined;
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i] ?? '';
    if (arg === '--destino') valor = argv[i + 1];
    else if (arg.startsWith('--destino=')) valor = arg.slice('--destino='.length);
  }
  if (valor === 'local' || valor === 'aws') return valor;
  throw new Error('Indica el destino con --destino local (o --destino aws, disponible en la tarea 9.7).');
}

/**
 * Contraseña de las Cuentas_Demo desde `PASATE_DEMO_PASSWORD` (Req. 4.4). Se exige la misma
 * política que el User Pool (Req. 2.7: 10 caracteres, una minúscula y un número) para que la
 * misma contraseña sirva en local y en AWS.
 */
export function leerContrasenaDemo(env: NodeJS.ProcessEnv = process.env): string {
  const valor = env.PASATE_DEMO_PASSWORD;
  if (valor === undefined || valor.trim() === '') {
    throw new Error(
      'Falta la variable PASATE_DEMO_PASSWORD con la contraseña de las cuentas demo. ' +
        'Defínela en el entorno o en un archivo .env local (ver .env.example) y vuelve a ejecutar el comando.',
    );
  }
  if (/^<.*>$/.test(valor.trim())) {
    throw new Error('PASATE_DEMO_PASSWORD todavía tiene el marcador de .env.example; reemplázalo por una contraseña de demo.');
  }
  if (valor.length < 10 || !/[a-z]/.test(valor) || !/\d/.test(valor)) {
    throw new Error('PASATE_DEMO_PASSWORD debe tener al menos 10 caracteres, una letra minúscula y un número.');
  }
  return valor;
}

/** Ejecuta `main` y termina con código 1 y solo el mensaje (sin traza) si falla. */
export function ejecutar(main: () => Promise<void>): void {
  main().catch((e: unknown) => {
    console.error(e instanceof Error ? e.message : String(e));
    process.exit(1);
  });
}
