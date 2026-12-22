// Dataset de demostración de Pásate (Req. 4). Función pura, sin E/S: el seed y las pruebas
// la llaman con el instante de ejecución. Todo es ficticio: personas, clubes y enlaces.
// Ningún club corresponde a una agrupación real y no se asume ninguna alianza.
import {
  CORREOS_CUENTAS_DEMO,
  instanteDesdeLocal,
  type ClaveCuentaDemo,
  partesLocales,
  UNIVERSIDADES,
  type Club,
  type EstadoCupos,
  type Evento,
  type RegistroCuenta,
  type Reserva,
  type Universidad,
} from '@pasate/core';

export interface DatosDemo {
  universidades: readonly Universidad[];
  clubes: Club[];
  cuentas: RegistroCuenta[];
  /** Eventos con sus contadores, calculados a partir de `reservas` (nunca escritos a mano). */
  eventos: Array<Evento & EstadoCupos>;
  reservas: Reserva[];
}

/** Ids estables: el README y las pruebas los citan. */
export const ID_CLUB = {
  ESPOL: 'demo-club-espol-robotica',
  UG: 'demo-club-ug-datos',
  UCSG: 'demo-club-ucsg-diseno',
} as const satisfies Record<Universidad, string>;

export const ID_CUENTA = {
  orgEspol: 'demo-org-espol',
  orgUg: 'demo-org-ug',
  orgUcsg: 'demo-org-ucsg',
  estEspol1: 'demo-est-espol-1',
  estEspol2: 'demo-est-espol-2',
  estUg1: 'demo-est-ug-1',
  estUg2: 'demo-est-ug-2',
  estUcsg1: 'demo-est-ucsg-1',
  estUcsg2: 'demo-est-ucsg-2',
} as const satisfies Record<ClaveCuentaDemo, string>;

const CORREO = CORREOS_CUENTAS_DEMO;

export const ID_EVENTO = {
  espolSoloPropia: 'demo-evt-espol-solo-propia',
  espolInvitadasUg: 'demo-evt-espol-invitadas-ug',
  ugPublicoGeneral: 'demo-evt-ug-publico-general',
  ucsgExternoAgotado: 'demo-evt-ucsg-externo-agotado',
} as const;

const DIA_MS = 24 * 60 * 60 * 1000;

/** Instante a `dias` días del día de `ahora` en Guayaquil, a la hora local `hora` (`HH:mm`). */
function enDias(ahora: Date, dias: number, hora: string): Date {
  const base = instanteDesdeLocal(partesLocales(ahora).fecha, hora);
  return new Date(base.getTime() + dias * DIA_MS);
}

function clubes(): Club[] {
  return [
    {
      id: ID_CLUB.ESPOL,
      nombre: 'Club de Robótica Faro Azul',
      tipo: 'CLUB',
      universidad: 'ESPOL',
      descripcion: 'Club ficticio de demostración. Armamos robots pequeños y enseñamos electrónica básica.',
      enlaces: ['https://example.com/faro-azul'],
      correoContacto: 'contacto.faroazul@espol.demo.test',
      esDemo: true,
    },
    {
      id: ID_CLUB.UG,
      nombre: 'Capítulo de Datos Manglar Norte',
      tipo: 'CAPITULO',
      universidad: 'UG',
      descripcion: 'Capítulo ficticio de demostración. Talleres de análisis y visualización de datos abiertos.',
      enlaces: [],
      correoContacto: 'contacto.manglarnorte@ug.demo.test',
      esDemo: true,
    },
    {
      id: ID_CLUB.UCSG,
      nombre: 'Asociación de Diseño Cerro Lindo',
      tipo: 'ASOCIACION',
      universidad: 'UCSG',
      descripcion: 'Asociación ficticia de demostración. Diseño de interfaces, bocetos y prototipos en papel.',
      enlaces: [],
      esDemo: true,
    },
  ];
}

function organizador(sub: string, universidad: Universidad, correo: string, nombre: string, apellido: string): RegistroCuenta {
  return {
    sub,
    universidad,
    rol: 'ORGANIZADOR',
    clubId: ID_CLUB[universidad],
    correo,
    nombre,
    apellido,
    intereses: [],
    esDemo: true,
    creadoPorRegistro: false,
  };
}

function estudiante(
  sub: string,
  universidad: Universidad,
  correo: string,
  nombre: string,
  apellido: string,
  carrera: string,
  semestre: number,
  intereses: string[],
): RegistroCuenta {
  return {
    sub,
    universidad,
    rol: 'ESTUDIANTE',
    correo,
    nombre,
    apellido,
    carrera,
    semestre,
    intereses,
    esDemo: true,
    creadoPorRegistro: false,
  };
}

function cuentas(): RegistroCuenta[] {
  return [
    // Los correos salen de `CORREOS_CUENTAS_DEMO` del core, que los reserva en el auto-registro.
    organizador(ID_CUENTA.orgEspol, 'ESPOL', CORREO.orgEspol, 'Valeria', 'Ortiz'),
    organizador(ID_CUENTA.orgUg, 'UG', CORREO.orgUg, 'Andrés', 'Villacís'),
    organizador(ID_CUENTA.orgUcsg, 'UCSG', CORREO.orgUcsg, 'Paula', 'Jaramillo'),
    estudiante(ID_CUENTA.estEspol1, 'ESPOL', CORREO.estEspol1, 'Mateo', 'Cedeño', 'Ingeniería en Computación', 5, ['robótica']),
    estudiante(ID_CUENTA.estEspol2, 'ESPOL', CORREO.estEspol2, 'Camila', 'Zambrano', 'Ingeniería Mecatrónica', 3, ['diseño']),
    estudiante(ID_CUENTA.estUg1, 'UG', CORREO.estUg1, 'Lucía', 'Mendoza', 'Ingeniería en Sistemas', 4, ['electrónica', 'datos']),
    estudiante(ID_CUENTA.estUg2, 'UG', CORREO.estUg2, 'Diego', 'Alvarado', 'Estadística', 6, ['datos']),
    estudiante(ID_CUENTA.estUcsg1, 'UCSG', CORREO.estUcsg1, 'Sofía', 'Rivadeneira', 'Diseño Gráfico', 2, ['ilustración']),
    estudiante(ID_CUENTA.estUcsg2, 'UCSG', CORREO.estUcsg2, 'Joaquín', 'Salazar', 'Arquitectura', 7, []),
  ];
}

function eventos(ahora: Date): Evento[] {
  return [
    {
      // Req. 4.6: ESPOL Solo_Propia. Un estudiante de UG o UCSG ve SOLO_UNIVERSIDAD_ANFITRIONA.
      id: ID_EVENTO.espolSoloPropia,
      titulo: 'Taller de soldadura electrónica para principiantes',
      descripcion: 'Práctica guiada de soldadura de componentes en placas perforadas. Se entregan materiales.',
      facilitador: { nombre: 'Ing. Rocío Paredes', resena: 'Facilitadora ficticia de demostración.' },
      inicio: enDias(ahora, 1, '10:00'),
      fin: enDias(ahora, 1, '12:00'),
      modalidad: 'PRESENCIAL',
      sede: { campus: 'Campus Gustavo Galindo', lugar: 'Laboratorio de Electrónica, bloque demo 1' },
      instrucciones: 'Llevar ropa de algodón y zapatos cerrados.',
      aforo: 15,
      politica: 'SOLO_PROPIA',
      invitadas: [],
      cupoExterno: 0,
      clubId: ID_CLUB.ESPOL,
      universidadAnfitriona: 'ESPOL',
      esDemo: true,
    },
    {
      // Req. 4.7: ESPOL Invitadas con UG y exactamente 1 Cupo_Externo libre.
      // Se eligió cupoExterno 2 con una Reserva_Externa demo de Diego (UG) en lugar de
      // cupoExterno 1 sin reservas, porque deja más casos visibles en el guion:
      // - Lucía (UG) reserva el último cupo externo.
      // - Después, otro estudiante UG vería CUPOS_EXTERNOS_AGOTADOS y Diego ve YA_RESERVADO.
      // - UCSG no está invitada: Sofía o Joaquín ven UNIVERSIDAD_NO_INVITADA.
      // - El panel muestra desde el inicio 2 ofrecidos y 1 reserva externa.
      id: ID_EVENTO.espolInvitadasUg,
      titulo: 'Introducción a Arduino con sensores',
      descripcion: 'Primeros pasos con Arduino: entradas, salidas y lectura de sensores de luz y temperatura.',
      facilitador: { nombre: 'Ing. Tomás Benítez', resena: 'Facilitador ficticio de demostración.' },
      inicio: enDias(ahora, 2, '15:00'),
      fin: enDias(ahora, 2, '17:00'),
      modalidad: 'HIBRIDA',
      sede: { campus: 'Campus Gustavo Galindo', lugar: 'Aula demo 204, edificio de laboratorios' },
      enlaceAcceso: 'https://meet.example.com/pasate-arduino',
      instrucciones:
        'Visitantes: entrar por la garita principal, mostrar la reserva en Pásate y la cédula. Llevar laptop si es posible.',
      aforo: 12,
      politica: 'INVITADAS',
      invitadas: ['UG'],
      cupoExterno: 2,
      clubId: ID_CLUB.ESPOL,
      universidadAnfitriona: 'ESPOL',
      esDemo: true,
    },
    {
      // Req. 4.8: Publico_General, virtual (sin sede, con enlace).
      id: ID_EVENTO.ugPublicoGeneral,
      titulo: 'Visualización de datos abiertos con hojas de cálculo',
      descripcion: 'Cómo limpiar un conjunto de datos abiertos y construir gráficos claros para un informe.',
      facilitador: { nombre: 'Lcda. Marta Quiñónez', resena: 'Facilitadora ficticia de demostración.' },
      inicio: enDias(ahora, 3, '18:00'),
      fin: enDias(ahora, 3, '19:30'),
      modalidad: 'VIRTUAL',
      enlaceAcceso: 'https://meet.example.com/pasate-datos',
      instrucciones: 'Conectarse 5 minutos antes con el enlace de la reserva. Tener una hoja de cálculo instalada.',
      aforo: 40,
      politica: 'PUBLICO_GENERAL',
      invitadas: [],
      cupoExterno: 20,
      clubId: ID_CLUB.UG,
      universidadAnfitriona: 'UG',
      esDemo: true,
    },
    {
      // Req. 4.9: Cupo_Externo agotado (2 de 2, de ESPOL y UG) y Cupo_Interno libre (1 de 8).
      id: ID_EVENTO.ucsgExternoAgotado,
      titulo: 'Bocetos rápidos para interfaces móviles',
      descripcion: 'Técnicas de bocetado en papel para explorar pantallas de una app antes de diseñarlas.',
      facilitador: { nombre: 'Dis. Gabriel Murillo', resena: 'Facilitador ficticio de demostración.' },
      inicio: enDias(ahora, 4, '09:00'),
      fin: enDias(ahora, 4, '11:00'),
      modalidad: 'PRESENCIAL',
      sede: { campus: 'Campus principal UCSG', lugar: 'Sala de diseño demo, planta baja' },
      instrucciones: 'Visitantes: registrarse en la entrada peatonal con la reserva de Pásate. Llevar lápiz y cuaderno.',
      aforo: 10,
      politica: 'PUBLICO_GENERAL',
      invitadas: [],
      cupoExterno: 2,
      clubId: ID_CLUB.UCSG,
      universidadAnfitriona: 'UCSG',
      esDemo: true,
    },
  ];
}

function reservaDemo(e: Evento, c: RegistroCuenta, ahora: Date): Reserva {
  return {
    eventoId: e.id,
    sub: c.sub,
    universidadEstudiante: c.universidad,
    universidadAnfitriona: e.universidadAnfitriona,
    tipo: c.universidad === e.universidadAnfitriona ? 'INTERNA' : 'EXTERNA',
    creadaEn: ahora,
    esDemo: true,
  };
}

/** Construye el dataset demo con fechas relativas a `ahora` (Req. 4.10). */
export function crearDatosDemo(ahora: Date): DatosDemo {
  const listaCuentas = cuentas();
  const listaEventos = eventos(ahora);
  const cuenta = (sub: string) => listaCuentas.find((c) => c.sub === sub) as RegistroCuenta;
  const evento = (id: string) => listaEventos.find((e) => e.id === id) as Evento;

  const reservas: Reserva[] = [
    reservaDemo(evento(ID_EVENTO.espolInvitadasUg), cuenta(ID_CUENTA.estUg2), ahora),
    reservaDemo(evento(ID_EVENTO.ucsgExternoAgotado), cuenta(ID_CUENTA.estEspol2), ahora),
    reservaDemo(evento(ID_EVENTO.ucsgExternoAgotado), cuenta(ID_CUENTA.estUg2), ahora),
    reservaDemo(evento(ID_EVENTO.ucsgExternoAgotado), cuenta(ID_CUENTA.estUcsg2), ahora),
  ];

  const conCupos = listaEventos.map((e) => {
    const propias = reservas.filter((r) => r.eventoId === e.id);
    return {
      ...e,
      reservasInternas: propias.filter((r) => r.tipo === 'INTERNA').length,
      reservasExternas: propias.filter((r) => r.tipo === 'EXTERNA').length,
    };
  });

  return { universidades: UNIVERSIDADES, clubes: clubes(), cuentas: listaCuentas, eventos: conCupos, reservas };
}
