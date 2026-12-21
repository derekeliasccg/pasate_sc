// Restablece los datos demo al estado inicial (Req. 4.11).
// Uso: npm run reset:local   (requiere `npm run local:db` y PASATE_DEMO_PASSWORD)
// Borra todo lo que hay en la tabla local (cuentas registradas, reservas, asistencias,
// eventos y credenciales creadas después) y vuelve a cargar el seed con fechas nuevas.
// Solo actúa sobre DynamoDB Local; `--destino aws` llega en la tarea 9.7.
import { ejecutar, leerContrasenaDemo, leerDestino } from './lib/cli';
import { abrirTablaLocal } from './lib/local';
import { restablecer } from './lib/seed-local';

ejecutar(async () => {
  const destino = leerDestino(process.argv.slice(2));
  if (destino === 'aws') throw new Error('El reset con --destino aws no está implementado (tarea 9.7).');

  const contrasena = leerContrasenaDemo();
  const { endpoint, tabla, doc, cerrar } = await abrirTablaLocal();
  try {
    const r = await restablecer(doc, tabla, { ahora: new Date(), contrasena });
    console.log(
      `Datos demo restablecidos en ${tabla} (${endpoint}): ${r.borrados} ítems borrados; ` +
        `${r.clubes} clubes, ${r.cuentas} cuentas, ${r.eventos} eventos y ${r.reservas} reservas demo cargados.`,
    );
  } finally {
    cerrar();
  }
});
