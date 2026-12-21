// Carga el Demo_Seed (Req. 4.1–4.10).
// Uso: npm run seed:local   (requiere `npm run local:db` y PASATE_DEMO_PASSWORD)
// Idempotente: reescribe los ítems del seed y no borra nada. Si la tabla tiene datos creados
// después del seed, se detiene y pide usar `npm run reset:local`.
// Solo actúa sobre DynamoDB Local; `--destino aws` llega en la tarea 9.7.
import { ejecutar, leerContrasenaDemo, leerDestino } from './lib/cli';
import { abrirTablaLocal } from './lib/local';
import { sembrar } from './lib/seed-local';

ejecutar(async () => {
  const destino = leerDestino(process.argv.slice(2));
  if (destino === 'aws') throw new Error('El seed con --destino aws no está implementado (tarea 9.7).');

  const contrasena = leerContrasenaDemo();
  const { endpoint, tabla, doc, cerrar } = await abrirTablaLocal();
  try {
    const r = await sembrar(doc, tabla, { ahora: new Date(), contrasena });
    console.log(
      `Seed cargado en ${tabla} (${endpoint}): ${r.clubes} clubes, ${r.cuentas} cuentas, ` +
        `${r.eventos} eventos y ${r.reservas} reservas demo.`,
    );
  } finally {
    cerrar();
  }
});
