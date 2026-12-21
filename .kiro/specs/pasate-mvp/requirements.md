# Requirements Document

## Introduction

Pásate es una web responsive para Semana CIAP dirigida a dos públicos: estudiantes universitarios y clubes estudiantiles de ESPOL, Universidad de Guayaquil (UG) y Universidad Católica de Santiago de Guayaquil (UCSG). "Club" es el término por defecto; un club puede ser de tipo club, capítulo, rama o asociación. Un estudiante descubre un taller de otra universidad, sabe si puede asistir y por qué, reserva un cupo y encuentra cómo entrar al campus sin conocer al organizador. Un club publica sus eventos, tiene un perfil público para que los estudiantes lo conozcan y un espacio privado para gestionarlos. Para el ODS 4, Pásate mide por separado los cupos externos ofrecidos, las reservas externas y las asistencias reales, con desglose por universidad.

Todo vive en una misma plataforma web. Al iniciar sesión, el servidor determina si la cuenta es de un estudiante o de un organizador, y la web muestra la interfaz, el menú y los perfiles que corresponden a ese rol.

Pásate se implementa sobre AWS siguiendo las buenas prácticas de AWS: Amazon Cognito para cuentas y sesión, Amazon API Gateway y AWS Lambda para el backend, Amazon DynamoDB para los datos y AWS Amplify Hosting para la web, todo definido con AWS CDK en TypeScript. La demo también se puede ensayar en local con datos precargados y el mismo código de reglas.

### Entrega

- Fecha límite: martes 22 de diciembre de 2026, 23:59 hora de Guayaquil (UTC-5).
- Prioridad: demo funcional, repositorio y README.
- Mínimo de commits: posiblemente 20, pendiente de confirmar en las bases. Cada commit representa un avance real.

### Prioridades

Cada requisito indica su prioridad:

- **Imprescindible:** forma parte del flujo obligatorio de la demo (publicar, ver elegibilidad, reservar con reglas atómicas, marcar asistencia, ver conteos) o de la entrega (entorno local, infraestructura, pruebas, README). Sin estos requisitos no hay entrega.
- **Deseable:** mejora la demo (registro, perfiles, indicadores, pulido visual, metas de rendimiento). Se implementa después de los imprescindibles y puede recortarse si el plazo no alcanza.

### Datos de demostración

- Todos los clubes, cuentas y eventos precargados son de demostración y se identifican como tales.
- El registro de estudiantes del MVP solo acepta correos en dominios demo (por ejemplo `@espol.demo.test`), para que nadie ingrese datos personales reales.
- No se asumen alianzas ni participantes confirmados. Los AWS Student Builder Groups de las tres universidades son candidatos al piloto; IEEE UCSG y Computer Society ESPOL son posibles incorporaciones. Ninguno aparece en los datos como participante.

### Fuera de alcance (enero)

Proyectos, búsqueda de colaboradores, lista de espera, códigos QR, notificaciones, verificación institucional, registro con dominios institucionales reales, verificación de correo, recuperación de contraseña, MFA, protección avanzada de amenazas de Cognito (plan de pago), dominio personalizado, alta de nuevos clubes por autoservicio, subida de imágenes o logos, multicampus real, cancelación de reservas, edición o cancelación de eventos publicados, IA generativa y chatbot.

### Forma de trabajo

- Kiro implementa las tareas en orden; Codex CLI revisa reglas, pruebas y diffs después de cada tarea, sin editar en paralelo los archivos que Kiro está modificando.
- Skills que guían la implementación: `aws-cdk` (infraestructura), `aws-serverless` (API Gateway y Lambda), `aws-database` (DynamoDB), `aws-auth` (Cognito), `aws-iam` (permisos mínimos), `aws-amplify` (Hosting), `aws-sdk-js-v3-usage` (SDK), `aws-billing-and-cost-management` (revisión de costo) e `impeccable` (UX móvil). No se agregan otras herramientas.
- El despliegue en AWS (`cdk deploy`) se ejecuta solo tras aprobación explícita y después de revisar el costo esperado, que debe ser menor a 1 USD al mes para el volumen de la demo.
- El repositorio de Pásate debe inicializarse dentro de la carpeta del proyecto. Hoy el repositorio git activo está en la carpeta de usuario (`C:\Users\User`), no en el proyecto.

### Decisiones asumidas (confirmar al aprobar)

1. Para ver el catálogo y los perfiles de clubes hay que iniciar sesión.
2. Los cupos se dividen en dos bolsas que no se mezclan: Reserva_Interna solo consume Cupo_Interno y Reserva_Externa solo consume Cupo_Externo.
3. Los Cupos_Externos_Ofrecidos se atribuyen a la universidad anfitriona; las reservas y asistencias externas se atribuyen a la universidad del estudiante.
4. La asistencia puede marcarse en cualquier momento en este MVP, para poder ensayar la demo con eventos futuros.
5. El Enlace_Acceso de eventos virtuales o híbridos solo se entrega a quien tiene Reserva y al Organizador_Anfitrion.
6. Las cuentas de organizador y los clubes están precargados; solo los estudiantes pueden registrarse.
7. La región de AWS es us-east-1.
8. En el Entorno_Local, Cognito se sustituye por la Identidad_Local, que aplica las mismas reglas de dominio y de Rol; los permisos, la elegibilidad y los cupos usan el mismo Modulo_Reglas.
9. El registro no tiene límite por IP: el navegador llama directamente a Cognito y limitar por IP requiere AWS WAF, que es de pago. El abuso se contiene con el Tope_Registros y el restablecimiento de datos demo.

## Glossary

- **Pasate_API**: Backend de Pásate. Valida tokens, autoriza, valida datos, aplica reglas de elegibilidad y cupos, registra perfiles, eventos, reservas y asistencias, y calcula conteos.
- **Pasate_Web**: Cliente web responsive de Pásate, en TypeScript, que consume la Pasate_API.
- **Interfaz_Estudiante**: Conjunto de pantallas y menú de la Pasate_Web para cuentas con Rol Estudiante.
- **Interfaz_Organizador**: Conjunto de pantallas y menú de la Pasate_Web para cuentas con Rol Organizador.
- **Modulo_Reglas**: Código único que implementa permisos, elegibilidad, cupos, asistencia y conteos, usado tanto en el Entorno_Local como en AWS Lambda.
- **Servicio_Identidad**: User Pool de Amazon Cognito que registra Cuentas, verifica contraseñas y emite Tokens_Acceso y Tokens_Refresco.
- **Token_Acceso**: JWT emitido por el Servicio_Identidad que la Pasate_Web envía a la Pasate_API en cada solicitud protegida.
- **Token_Refresco**: Token emitido por el Servicio_Identidad para obtener nuevos Tokens_Acceso.
- **Disparador_Preregistro**: Función Lambda de pre-registro del Servicio_Identidad que valida el dominio del correo.
- **Disparador_Postconfirmacion**: Función Lambda de post-confirmación del Servicio_Identidad que crea el Registro_Cuenta.
- **Identidad_Local**: Adaptador del Entorno_Local que emula el registro e inicio de sesión del Servicio_Identidad con tokens firmados localmente.
- **Almacen_Datos**: Amazon DynamoDB en AWS, o DynamoDB Local en el Entorno_Local.
- **Registro_Cuenta**: Elemento del Almacen_Datos, identificado por el identificador de usuario del Servicio_Identidad, que guarda Universidad, Rol, Club y Perfil_Usuario. Es la única fuente de Universidad, Rol y Club para autorizar.
- **Infraestructura_AWS**: Conjunto de recursos de AWS definidos con AWS CDK en TypeScript en el repositorio.
- **Demo_Seed**: Proceso que carga y restablece los datos de demostración en el Almacen_Datos y en el Servicio_Identidad o la Identidad_Local.
- **Entorno_Local**: Ejecución completa de Pásate en la máquina del desarrollador, con Almacen_Datos local, Identidad_Local y datos de demostración.
- **Test_Suite**: Conjunto de pruebas automatizadas del proyecto.
- **README**: Archivo README.md en la raíz del repositorio.
- **Universidad**: Una de ESPOL, UG o UCSG.
- **Dominios_Permitidos**: Tabla configurable que asocia cada dominio de correo aceptado en el registro con una Universidad. En el MVP solo contiene dominios demo: `espol.demo.test` → ESPOL, `ug.demo.test` → UG y `ucsg.demo.test` → UCSG.
- **Club**: Agrupación estudiantil de demostración que pertenece a exactamente una Universidad.
- **Tipo_Club**: Club (valor por defecto), Capitulo, Rama o Asociacion.
- **Perfil_Publico_Club**: Vista de un Club visible para cualquier Sesion.
- **Perfil_Privado_Club**: Espacio de gestión de un Club dentro de la Interfaz_Organizador, accesible solo para sus Organizadores.
- **Cuenta**: Cuenta de usuario con correo, contraseña, nombre, apellido, Universidad y Rol.
- **Cuenta_Demo**: Cuenta precargada por el Demo_Seed con nombre ficticio.
- **Rol**: Estudiante u Organizador.
- **Estudiante**: Cuenta con Rol Estudiante.
- **Organizador**: Cuenta_Demo con Rol Organizador, vinculada a exactamente un Club.
- **Perfil_Usuario**: Datos de la Cuenta visibles y editables por su titular en la pantalla Mi_Perfil.
- **Mi_Perfil**: Pantalla donde el titular de una Cuenta ve y edita su Perfil_Usuario.
- **Sesion**: Estado autenticado de la Pasate_Web, respaldado por un Token_Acceso vigente, del que la Pasate_API deriva la Cuenta y, a través del Registro_Cuenta, la Universidad, el Rol y el Club.
- **Evento**: Taller o actividad publicada por un Club.
- **Facilitador**: Persona que imparte el Evento, con nombre y una reseña breve.
- **Club_Anfitrion**: Club que publicó el Evento.
- **Universidad_Anfitriona**: Universidad del Club_Anfitrion.
- **Organizador_Anfitrion**: Organizador vinculado al Club_Anfitrion de un Evento.
- **Modalidad**: Presencial, Virtual o Hibrida.
- **Sede**: Campus de la Universidad_Anfitriona y lugar dentro de él (edificio, aula o punto de encuentro).
- **Enlace_Acceso**: URL https para eventos virtuales o híbridos.
- **Instrucciones_Visitantes**: Texto del organizador sobre cómo llegar, entrar al campus y qué llevar.
- **Aforo**: Número total de cupos del Evento.
- **Politica_Inscripcion**: Regla de quién puede reservar: Solo_Propia (solo estudiantes de la Universidad_Anfitriona), Invitadas (Universidad_Anfitriona más las Universidades_Invitadas) o Publico_General (estudiantes de cualquier Universidad, con sesión iniciada).
- **Universidades_Invitadas**: Lista de Universidades distintas de la Universidad_Anfitriona que pueden reservar en un Evento con Politica_Inscripcion Invitadas.
- **Estudiante_Interno**: Estudiante cuya Universidad es la Universidad_Anfitriona del Evento.
- **Estudiante_Externo**: Estudiante cuya Universidad es distinta de la Universidad_Anfitriona del Evento.
- **Cupo_Externo**: Parte del Aforo reservada solo para Estudiantes_Externos.
- **Cupo_Interno**: Aforo menos Cupo_Externo; solo para Estudiantes_Internos.
- **Reserva**: Registro de que un Estudiante ocupa un cupo en un Evento.
- **Reserva_Interna**: Reserva de un Estudiante_Interno.
- **Reserva_Externa**: Reserva de un Estudiante_Externo.
- **Asistencia**: Marca registrada por el Organizador_Anfitrion sobre una Reserva, indicando que el Estudiante asistió.
- **Cupos_Externos_Ofrecidos**: Valor de Cupo_Externo configurado en un Evento; no cambia con las reservas.
- **Reservas_Externas**: Número de Reservas_Externas de un Evento o conjunto de Eventos.
- **Asistencias_Externas**: Número de Reservas_Externas con Asistencia de un Evento o conjunto de Eventos.
- **Catalogo**: Lista de Eventos publicados visible para cualquier Sesion.
- **Ficha_Evento**: Vista de detalle de un Evento.
- **Estado_Elegibilidad**: Resultado de evaluar si la Sesion actual puede reservar un Evento: Puede_Reservar, Ya_Reservado o No_Puede_Reservar con un Motivo_Restriccion.
- **Motivo_Restriccion**: Código con texto en español que explica por qué no se puede reservar: NO_ES_ESTUDIANTE, EVENTO_INICIADO, SOLO_UNIVERSIDAD_ANFITRIONA, UNIVERSIDAD_NO_INVITADA, YA_RESERVADO, CUPOS_INTERNOS_AGOTADOS o CUPOS_EXTERNOS_AGOTADOS.
- **Mis_Reservas**: Vista del Estudiante con sus Reservas.
- **Panel_Organizador**: Vista del Organizador con los Eventos de su Club, sus reservas, asistencias y conteos.
- **Vista_Indicadores**: Vista agregada de indicadores ODS 4 por Universidad.
- **Sistema_Visual**: Conjunto único de tokens de diseño (colores, tipografía, espaciado, radios) y componentes reutilizables de la Pasate_Web.
- **Zona_Horaria_Guayaquil**: America/Guayaquil (UTC-5, sin horario de verano).
- **Respuesta_Error**: Cuerpo JSON de toda respuesta de error de la Pasate_API, con `codigo`, `mensaje`, `idSolicitud` y, si hay errores de validación, `campos`.
- **Tope_Registros**: Número máximo configurable de Cuentas creadas por registro; 300 por defecto.
- **Prueba_Humo**: Script que verifica el flujo básico contra la Infraestructura_AWS desplegada.

## Requirements

### Requirement 1: Inicio de sesión e interfaz según el rol

**Prioridad:** Imprescindible

**User Story:** Como usuario de Pásate, quiero que al iniciar sesión la plataforma sepa si soy estudiante u organizador y me muestre mis opciones, para no ver funciones que no me corresponden.

#### Acceptance Criteria

1. WHEN una persona envía credenciales válidas de una Cuenta, THE Servicio_Identidad SHALL emitir un Token_Acceso con validez máxima de 60 minutos y un Token_Refresco con validez máxima de 8 horas.
2. IF las credenciales enviadas no son válidas, THEN THE Servicio_Identidad SHALL rechazar el inicio de sesión con el mismo mensaje genérico tanto si la Cuenta existe como si no.
3. THE Pasate_Web SHALL guardar los tokens en cookies con los atributos Secure y SameSite=Strict, sin usar localStorage ni sessionStorage.
4. THE Pasate_API SHALL validar en cada solicitud protegida la firma, el emisor, el cliente de aplicación, el tipo y la expiración del Token_Acceso.
5. THE Pasate_API SHALL obtener la Universidad, el Rol y el Club de cada solicitud del Registro_Cuenta asociado al identificador de usuario del Token_Acceso.
6. IF una solicitud incluye valores de Universidad, Rol, Club o identificador de Cuenta en el cuerpo, la consulta o las cabeceras, THEN THE Pasate_API SHALL ignorar esos valores para toda decisión de autorización, elegibilidad y conteo.
7. WHEN la Pasate_Web obtiene una Sesion con Rol Estudiante, THE Pasate_Web SHALL mostrar la Interfaz_Estudiante con el menú Catálogo, Mis reservas, Clubes, Indicadores y Mi perfil.
8. WHEN la Pasate_Web obtiene una Sesion con Rol Organizador, THE Pasate_Web SHALL mostrar la Interfaz_Organizador con el menú Mis eventos, Publicar evento, Mi club, Catálogo, Indicadores y Mi perfil.
9. THE Pasate_Web SHALL decidir qué interfaz mostrar a partir del Rol que devuelve la Pasate_API para la Sesion, sin usar un Rol guardado en el navegador.
10. IF una Sesion con Rol Estudiante abre una pantalla de la Interfaz_Organizador, THEN THE Pasate_Web SHALL mostrar un aviso de acceso no permitido y un enlace a la Interfaz_Estudiante.
11. IF una solicitud a un endpoint protegido no incluye un Token_Acceso válido y vigente, THEN THE Pasate_API SHALL responder con estado 401 sin datos del recurso.
12. WHEN una persona cierra sesión, THE Pasate_Web SHALL revocar el Token_Refresco en el Servicio_Identidad y borrar los tokens del navegador.
13. THE Pasate_API SHALL aceptar solicitudes de origen cruzado solo desde el origen configurado de la Pasate_Web.

### Requirement 2: Registro de estudiantes con dominios demo

**Prioridad:** Deseable

**User Story:** Como estudiante, quiero crear mi cuenta con mis datos, para reservar eventos sin pedirle una cuenta a nadie.

#### Acceptance Criteria

1. WHEN una persona envía el formulario de registro con correo, contraseña, nombre, apellido, carrera y semestre válidos, THE Servicio_Identidad SHALL crear una Cuenta con el correo, el nombre y el apellido.
2. IF el dominio del correo no está en los Dominios_Permitidos, THEN THE Disparador_Preregistro SHALL rechazar el registro sin crear la Cuenta.
3. IF el Disparador_Preregistro rechaza el registro, THEN THE Pasate_Web SHALL mostrar un error en el campo correo con la lista de dominios aceptados.
4. WHEN el Disparador_Preregistro recibe un registro con dominio en los Dominios_Permitidos, THE Disparador_Preregistro SHALL confirmar la Cuenta sin verificación de correo.
5. WHEN el Servicio_Identidad confirma una Cuenta creada por registro, THE Disparador_Postconfirmacion SHALL crear su Registro_Cuenta con Rol Estudiante y la Universidad que los Dominios_Permitidos asocian al dominio del correo.
6. IF el correo ya pertenece a una Cuenta, THEN THE Servicio_Identidad SHALL rechazar el registro sin modificar la Cuenta existente.
7. IF la contraseña tiene menos de 10 caracteres o no incluye al menos una letra minúscula y un número, THEN THE Servicio_Identidad SHALL rechazar el registro.
8. IF el nombre o el apellido tienen menos de 1 o más de 60 caracteres, la carrera tiene menos de 2 o más de 80 caracteres, o el semestre no es un entero entre 1 y 12, THEN THE Pasate_Web SHALL impedir el envío y mostrar un error en cada campo inválido.
9. THE Pasate_API SHALL delegar la verificación y el almacenamiento de contraseñas al Servicio_Identidad, sin recibir ni almacenar contraseñas.
10. THE Servicio_Identidad SHALL permitir que el cliente de aplicación escriba solo los atributos correo, nombre y apellido.
11. THE Disparador_Postconfirmacion SHALL asignar el Rol Estudiante a toda Cuenta creada por registro, sin ofrecer registro de Organizadores.
12. WHEN el registro se completa con éxito, THE Pasate_Web SHALL iniciar la Sesion, guardar la carrera y el semestre en el Perfil_Usuario y mostrar la Interfaz_Estudiante sin pedir un nuevo inicio de sesión.
13. IF el número de Cuentas creadas por registro alcanzó el Tope_Registros, THEN THE Disparador_Preregistro SHALL rechazar el nuevo registro con el mensaje de que el cupo de cuentas de la demo está agotado.
14. THE Pasate_Web SHALL mostrar en el formulario de registro un aviso de que Pásate es una demo, que solo acepta correos de los Dominios_Permitidos y que no deben ingresarse datos personales reales.

### Requirement 3: Perfil de usuario según el rol

**Prioridad:** Deseable

**User Story:** Como usuario, quiero tener mi perfil con mis datos dentro de la misma plataforma y poder actualizarlos, para que los organizadores sepan quién reservó.

#### Acceptance Criteria

1. THE Pasate_Web SHALL mostrar Mi_Perfil dentro de la interfaz que corresponde al Rol de la Sesion.
2. WHILE la Sesion tiene Rol Estudiante, THE Pasate_Web SHALL mostrar en Mi_Perfil nombre, apellido, correo, Universidad, Rol, carrera, semestre, intereses y una presentación breve.
3. WHILE la Sesion tiene Rol Organizador, THE Pasate_Web SHALL mostrar en Mi_Perfil nombre, apellido, correo, Universidad, Rol y Club, con un enlace a Mi club.
4. THE Pasate_Web SHALL mostrar el correo, la Universidad, el Rol y el Club de Mi_Perfil como datos de solo lectura.
5. WHEN el titular envía cambios válidos de su Perfil_Usuario, THE Pasate_API SHALL guardarlos en su propio Registro_Cuenta.
6. IF una edición de Perfil_Usuario incluye correo, Universidad, Rol o Club, THEN THE Pasate_API SHALL ignorar esos campos sin modificarlos.
7. IF la presentación breve supera 280 caracteres, o los intereses superan 5 elementos o un elemento supera 30 caracteres, THEN THE Pasate_API SHALL rechazar la edición con un error en el campo correspondiente.
8. THE Pasate_API SHALL permitir leer y editar un Perfil_Usuario solo a su titular.
9. WHEN el Organizador_Anfitrion consulta las reservas de su Evento, THE Pasate_API SHALL devolver de cada Estudiante solo nombre, apellido, Universidad y carrera.

### Requirement 4: Datos de demostración identificados

**Prioridad:** Imprescindible

**User Story:** Como equipo, quiero datos demo realistas pero claramente ficticios, para ensayar la demo sin datos personales reales ni alianzas asumidas.

#### Acceptance Criteria

1. THE Demo_Seed SHALL cargar las Universidades ESPOL, UG y UCSG, al menos un Club por Universidad, al menos un Organizador por Club y al menos dos Estudiantes por Universidad.
2. THE Demo_Seed SHALL cargar Clubes de al menos dos Tipos_Club distintos.
3. THE Demo_Seed SHALL usar nombres ficticios de personas y Clubes que no correspondan a agrupaciones reales, y correos en los Dominios_Permitidos.
4. THE Demo_Seed SHALL leer las contraseñas de las Cuentas_Demo de AWS desde variables de entorno en el momento de ejecución, sin guardarlas en el repositorio.
5. THE Pasate_Web SHALL mostrar una etiqueta visible "Demo" junto al nombre de cada Club, Cuenta_Demo y Evento cargado por el Demo_Seed.
6. THE Demo_Seed SHALL cargar un Evento de ESPOL con Politica_Inscripcion Solo_Propia.
7. THE Demo_Seed SHALL cargar un Evento de ESPOL con Politica_Inscripcion Invitadas, con UG entre las Universidades_Invitadas y exactamente un Cupo_Externo disponible.
8. THE Demo_Seed SHALL cargar un Evento con Politica_Inscripcion Publico_General.
9. THE Demo_Seed SHALL cargar un Evento cuyo Cupo_Externo esté agotado y cuyo Cupo_Interno tenga cupos disponibles.
10. THE Demo_Seed SHALL fijar el inicio de cada Evento cargado en una fecha posterior a la fecha de ejecución del Demo_Seed.
11. WHEN se ejecuta el comando de restablecimiento de datos demo, THE Demo_Seed SHALL dejar los datos en el estado inicial, eliminando las Cuentas registradas, Registros_Cuenta, Reservas, Asistencias y Eventos creados después de la carga.

### Requirement 5: Perfil público y privado del club

**Prioridad:** Deseable

**User Story:** Como club estudiantil, quiero un perfil público que los estudiantes puedan conocer y un espacio privado para gestionarlo, para atraer asistentes de otras universidades.

#### Acceptance Criteria

1. WHEN una Sesion abre el Perfil_Publico_Club, THE Pasate_Web SHALL mostrar nombre, Tipo_Club, Universidad, descripción, enlaces públicos, correo de contacto público y los Eventos publicados de ese Club cuyo fin es posterior al momento actual.
2. WHEN un Estudiante abre la sección Clubes, THE Pasate_Web SHALL listar todos los Clubes con nombre, Tipo_Club y Universidad, con filtro por Universidad.
3. THE Pasate_Web SHALL enlazar el nombre del Club_Anfitrion en la Ficha_Evento con su Perfil_Publico_Club.
4. THE Pasate_Web SHALL mostrar el Perfil_Privado_Club solo dentro de la Interfaz_Organizador y solo para los Organizadores de ese Club.
5. WHEN un Organizador abre Mi club, THE Pasate_Web SHALL mostrar el Perfil_Privado_Club con el formulario de edición de descripción, enlaces públicos y correo de contacto público, y una vista previa del Perfil_Publico_Club.
6. WHEN un Organizador envía cambios válidos del perfil de su Club, THE Pasate_API SHALL guardarlos y reflejarlos en el Perfil_Publico_Club.
7. IF una cuenta que no es Organizador de ese Club intenta editar su perfil, THEN THE Pasate_API SHALL rechazar la solicitud con estado 403 sin modificar datos.
8. IF la descripción supera 600 caracteres, hay más de 3 enlaces públicos, algún enlace no es una URL https válida o el correo de contacto no tiene formato de correo, THEN THE Pasate_API SHALL rechazar la edición con un error en el campo correspondiente.
9. THE Pasate_API SHALL mantener el nombre, el Tipo_Club y la Universidad de cada Club como datos de solo lectura en el MVP.
10. THE Pasate_Web SHALL representar cada Club con un avatar generado a partir de sus iniciales, sin subida de imágenes.

### Requirement 6: Publicación de eventos

**Prioridad:** Imprescindible

**User Story:** Como organizador, quiero publicar un evento con quién lo imparte, de qué trata, dónde y cuándo es, el aforo, si admite otras universidades y cuántos cupos externos ofrezco, para que estudiantes de otras universidades puedan asistir sin contactarme.

#### Acceptance Criteria

1. WHEN un Organizador envía un Evento que cumple todas las validaciones, THE Pasate_API SHALL publicarlo con el Club del Registro_Cuenta como Club_Anfitrion y la Universidad de ese Club como Universidad_Anfitriona.
2. IF una cuenta con Rol Estudiante intenta publicar un Evento, THEN THE Pasate_API SHALL rechazar la solicitud con estado 403 sin crear el Evento.
3. IF el título está vacío o tiene menos de 3 o más de 120 caracteres, THEN THE Pasate_API SHALL rechazar el Evento con un error en el campo título.
4. IF la descripción del Evento tiene menos de 10 o más de 2000 caracteres, THEN THE Pasate_API SHALL rechazar el Evento con un error en el campo descripción.
5. IF el nombre del Facilitador tiene menos de 2 o más de 80 caracteres, o su reseña supera 280 caracteres, THEN THE Pasate_API SHALL rechazar el Evento con un error en el campo facilitador.
6. IF la fecha y hora de inicio no es posterior al momento de la solicitud, THEN THE Pasate_API SHALL rechazar el Evento con un error en el campo inicio.
7. IF la hora de fin no es posterior a la fecha y hora de inicio, THEN THE Pasate_API SHALL rechazar el Evento con un error en el campo fin.
8. THE Pasate_API SHALL interpretar la fecha y las horas ingresadas en el formulario como Zona_Horaria_Guayaquil.
9. IF la Modalidad es Presencial o Hibrida y falta el lugar de la Sede, THEN THE Pasate_API SHALL rechazar el Evento con un error en el campo sede.
10. IF la Modalidad es Virtual o Hibrida y el Enlace_Acceso falta o no es una URL https válida, THEN THE Pasate_API SHALL rechazar el Evento con un error en el campo enlace.
11. IF el Aforo no es un entero entre 1 y 500, THEN THE Pasate_API SHALL rechazar el Evento con un error en el campo aforo.
12. IF la Politica_Inscripcion es Solo_Propia y el Cupo_Externo es distinto de 0, THEN THE Pasate_API SHALL rechazar el Evento con un error en el campo cupo externo.
13. IF la Politica_Inscripcion es Invitadas o Publico_General y el Cupo_Externo no es un entero entre 1 y el Aforo, THEN THE Pasate_API SHALL rechazar el Evento con un error en el campo cupo externo.
14. IF la Politica_Inscripcion es Invitadas y las Universidades_Invitadas están vacías, incluyen la Universidad_Anfitriona o incluyen un valor que no es Universidad, THEN THE Pasate_API SHALL rechazar el Evento con un error en el campo universidades invitadas.
15. IF la Politica_Inscripcion es Invitadas o Publico_General y las Instrucciones_Visitantes están vacías, THEN THE Pasate_API SHALL rechazar el Evento con un error en el campo instrucciones.
16. IF las Instrucciones_Visitantes superan 1000 caracteres, THEN THE Pasate_API SHALL rechazar el Evento con un error en el campo instrucciones.
17. IF una o más validaciones fallan, THEN THE Pasate_API SHALL responder con estado 400 y la lista de errores por campo, sin crear el Evento.
18. THE Pasate_Web SHALL agrupar el formulario de publicación en secciones: información del Evento (título, descripción, Facilitador), fecha y lugar (fecha, hora de inicio, hora de fin, Modalidad, Sede, Enlace_Acceso, Instrucciones_Visitantes) e inscripción (Aforo, Politica_Inscripcion, Universidades_Invitadas, Cupo_Externo).
19. WHILE el Organizador elige la Politica_Inscripcion Invitadas en el formulario, THE Pasate_Web SHALL mostrar la selección de Universidades_Invitadas con solo las dos Universidades distintas de la Universidad_Anfitriona.
20. WHILE el Organizador elige la Politica_Inscripcion Solo_Propia en el formulario, THE Pasate_Web SHALL fijar el Cupo_Externo en 0 y deshabilitar su edición.
21. WHILE el Organizador edita el Aforo o el Cupo_Externo en el formulario, THE Pasate_Web SHALL mostrar el Cupo_Interno resultante.

### Requirement 7: Catálogo y ficha del evento

**Prioridad:** Imprescindible

**User Story:** Como estudiante, quiero ver los eventos de las tres universidades y saber, antes de intentarlo, si puedo reservar y por qué no, para decidir rápido a cuál ir.

#### Acceptance Criteria

1. WHILE no existe una Sesion válida, THE Pasate_Web SHALL mostrar únicamente las pantallas de inicio de sesión y de registro.
2. WHILE existe una Sesion válida, THE Pasate_Web SHALL mostrar en el Catalogo todos los Eventos publicados cuyo fin es posterior al momento actual, de las tres Universidades y con cualquier Politica_Inscripcion, ordenados por inicio ascendente.
3. THE Pasate_Web SHALL mostrar en cada tarjeta del Catalogo el título, la Universidad_Anfitriona, el Club_Anfitrion, el Facilitador, la fecha y hora en Zona_Horaria_Guayaquil, la Modalidad y el Estado_Elegibilidad.
4. WHEN el usuario elige una Universidad en el filtro del Catalogo, THE Pasate_Web SHALL mostrar solo los Eventos de esa Universidad_Anfitriona.
5. WHEN el usuario abre una Ficha_Evento, THE Pasate_Web SHALL mostrar título, descripción, Facilitador con su reseña, fecha, hora de inicio y fin, Modalidad, Sede, Instrucciones_Visitantes, Politica_Inscripcion en lenguaje claro, Universidades_Invitadas, Aforo, cupos disponibles de la bolsa que corresponde a la Sesion y Estado_Elegibilidad.
6. THE Pasate_API SHALL calcular el Estado_Elegibilidad de cada Evento para la Sesion con la misma función del Modulo_Reglas que usa al crear una Reserva.
7. WHILE el Estado_Elegibilidad es No_Puede_Reservar, THE Pasate_Web SHALL mostrar el texto del Motivo_Restriccion junto al botón de reservar, sin depender solo del color.
8. WHILE el Estado_Elegibilidad de un Estudiante es No_Puede_Reservar, THE Pasate_Web SHALL mantener visible el botón de reservar para que la solicitud llegue a la Pasate_API y sea esta quien la rechace.
9. WHILE la Sesion tiene Rol Organizador, THE Pasate_Web SHALL mostrar el Catalogo y las Fichas_Evento sin botón de reservar.
10. IF la Sesion no tiene una Reserva en el Evento y no corresponde al Organizador_Anfitrion, THEN THE Pasate_API SHALL omitir el Enlace_Acceso de la respuesta de la Ficha_Evento.
11. THE Pasate_Web SHALL dar a cada Ficha_Evento una URL propia que pueda copiarse y compartirse.
12. IF una persona sin Sesion abre la URL de una Ficha_Evento, THEN THE Pasate_Web SHALL mostrar el inicio de sesión y, tras un inicio de sesión exitoso, abrir esa Ficha_Evento.
13. THE Pasate_Web SHALL aceptar como destino de retorno tras el inicio de sesión solo rutas internas de la Pasate_Web.

### Requirement 8: Reglas de elegibilidad y cupos al reservar

**Prioridad:** Imprescindible

**User Story:** Como estudiante, quiero reservar en eventos donde mi universidad está habilitada, y que el servidor rechace los que no, para que nadie ocupe un cupo que no le corresponde.

#### Acceptance Criteria

1. WHEN la Pasate_API evalúa una solicitud de Reserva, THE Pasate_API SHALL clasificarla como Reserva_Interna si la Universidad del Registro_Cuenta es la Universidad_Anfitriona y como Reserva_Externa en caso contrario.
2. IF el Registro_Cuenta tiene Rol Organizador, THEN THE Pasate_API SHALL rechazar la Reserva con Motivo_Restriccion NO_ES_ESTUDIANTE.
3. IF el inicio del Evento no es posterior al momento de la solicitud, THEN THE Pasate_API SHALL rechazar la Reserva con Motivo_Restriccion EVENTO_INICIADO.
4. IF un Estudiante_Externo solicita una Reserva en un Evento con Politica_Inscripcion Solo_Propia, THEN THE Pasate_API SHALL rechazarla con Motivo_Restriccion SOLO_UNIVERSIDAD_ANFITRIONA.
5. IF un Estudiante_Externo cuya Universidad no está en las Universidades_Invitadas solicita una Reserva en un Evento con Politica_Inscripcion Invitadas, THEN THE Pasate_API SHALL rechazarla con Motivo_Restriccion UNIVERSIDAD_NO_INVITADA.
6. IF el Estudiante ya tiene una Reserva en el Evento, THEN THE Pasate_API SHALL rechazar la nueva solicitud con Motivo_Restriccion YA_RESERVADO.
7. IF un Estudiante_Interno solicita una Reserva y el Cupo_Interno disponible es 0, THEN THE Pasate_API SHALL rechazarla con Motivo_Restriccion CUPOS_INTERNOS_AGOTADOS aunque queden Cupos_Externos disponibles.
8. IF un Estudiante_Externo habilitado solicita una Reserva y el Cupo_Externo disponible es 0, THEN THE Pasate_API SHALL rechazarla con Motivo_Restriccion CUPOS_EXTERNOS_AGOTADOS aunque queden Cupos_Internos disponibles.
9. IF se cumplen varios Motivos_Restriccion a la vez, THEN THE Pasate_API SHALL devolver el primero en este orden: NO_ES_ESTUDIANTE, EVENTO_INICIADO, SOLO_UNIVERSIDAD_ANFITRIONA, UNIVERSIDAD_NO_INVITADA, YA_RESERVADO, CUPOS_INTERNOS_AGOTADOS, CUPOS_EXTERNOS_AGOTADOS.
10. IF la Pasate_API rechaza una Reserva por un Motivo_Restriccion, THEN THE Pasate_API SHALL responder con estado 403 para NO_ES_ESTUDIANTE, SOLO_UNIVERSIDAD_ANFITRIONA y UNIVERSIDAD_NO_INVITADA, y con estado 409 para EVENTO_INICIADO, YA_RESERVADO y los cupos agotados, sin crear Reserva ni modificar cupos.
11. IF el Evento solicitado no existe, THEN THE Pasate_API SHALL responder con estado 404 sin crear Reserva.
12. WHEN una solicitud de Reserva no tiene ningún Motivo_Restriccion, THE Pasate_API SHALL crear la Reserva, descontar un cupo de la bolsa que le corresponde y responder con estado 201 incluyendo las Instrucciones_Visitantes, la Sede y, si aplica, el Enlace_Acceso.
13. THE Pasate_API SHALL descontar cada Reserva_Interna solo del Cupo_Interno y cada Reserva_Externa solo del Cupo_Externo.
14. THE Modulo_Reglas SHALL recibir el momento actual como parámetro de cada evaluación, sin leer directamente el reloj del sistema.

### Requirement 9: Reserva atómica sin duplicados ni sobreventa

**Prioridad:** Imprescindible

**User Story:** Como organizador, quiero que el último cupo lo obtenga una sola persona aunque dos lo pidan a la vez, para no tener más asistentes que aforo.

#### Acceptance Criteria

1. THE Pasate_API SHALL ejecutar la verificación de Reserva existente, la verificación de cupo disponible, la creación de la Reserva y el descuento del cupo como una única transacción condicional del Almacen_Datos.
2. WHEN N solicitudes simultáneas de Estudiantes habilitados y distintos compiten por K cupos restantes de la misma bolsa de un Evento, THE Pasate_API SHALL aceptar exactamente el mínimo entre N y K y rechazar las demás con el Motivo_Restriccion de cupos agotados de esa bolsa.
3. WHEN el mismo Estudiante envía dos o más solicitudes simultáneas de Reserva para el mismo Evento, THE Pasate_API SHALL crear como máximo una Reserva y descontar como máximo un cupo.
4. THE Pasate_API SHALL mantener, para cada Evento, el número de Reservas_Internas menor o igual que el Cupo_Interno y el número de Reservas_Externas menor o igual que el Cupo_Externo.
5. IF la transacción de Reserva falla, THEN THE Pasate_API SHALL dejar sin cambios tanto las Reservas como los cupos del Evento.

### Requirement 10: Mis reservas y acceso al campus

**Prioridad:** Imprescindible

**User Story:** Como estudiante externo, quiero ver mis reservas con las instrucciones para entrar al campus, para llegar al taller sin conocer al organizador.

#### Acceptance Criteria

1. WHEN un Estudiante abre Mis_Reservas, THE Pasate_Web SHALL mostrar cada Reserva con título del Evento, fecha y hora en Zona_Horaria_Guayaquil, Universidad_Anfitriona, Sede, Instrucciones_Visitantes, Enlace_Acceso si la Modalidad es Virtual o Hibrida y estado de Asistencia.
2. THE Pasate_API SHALL devolver en Mis_Reservas solo las Reservas de la Cuenta de la Sesion.
3. WHEN una Reserva se crea con éxito, THE Pasate_Web SHALL mostrar una confirmación con la Sede, las Instrucciones_Visitantes y, si aplica, el Enlace_Acceso, sin que el usuario cambie de pantalla.
4. WHEN la Pasate_API rechaza una Reserva, THE Pasate_Web SHALL mostrar el texto del Motivo_Restriccion recibido y actualizar el Estado_Elegibilidad y los cupos disponibles de la Ficha_Evento.

### Requirement 11: Gestión de reservas y marca de asistencia

**Prioridad:** Imprescindible

**User Story:** Como organizador anfitrión, quiero ver las reservas de mis eventos y marcar quién asistió, para medir asistencias reales.

#### Acceptance Criteria

1. WHEN un Organizador abre Mis eventos, THE Pasate_Web SHALL listar solo los Eventos cuyo Club_Anfitrion es el Club del Registro_Cuenta, incluidos los que ya terminaron, separados en próximos y pasados.
2. WHEN el Organizador_Anfitrion abre las reservas de un Evento, THE Pasate_Web SHALL mostrar por cada Reserva el nombre y apellido del Estudiante, su Universidad, su carrera, si es Reserva_Interna o Reserva_Externa y su estado de Asistencia, sin mostrar correos.
3. IF un Organizador que no es el Organizador_Anfitrion solicita la lista de reservas o marca la Asistencia de un Evento, THEN THE Pasate_API SHALL responder con estado 403 sin devolver ni modificar datos.
4. IF una cuenta con Rol Estudiante intenta marcar una Asistencia, THEN THE Pasate_API SHALL responder con estado 403 sin modificar datos.
5. WHEN el Organizador_Anfitrion marca la Asistencia de una Reserva sin Asistencia de su Evento, THE Pasate_API SHALL registrar la Asistencia con la fecha y hora de la marca.
6. WHEN el Organizador_Anfitrion marca la Asistencia de una Reserva que ya tiene Asistencia, THE Pasate_API SHALL responder con éxito sin cambiar la marca existente ni los conteos.
7. WHEN llegan dos o más marcas simultáneas de Asistencia sobre la misma Reserva, THE Pasate_API SHALL registrar una sola Asistencia.
8. IF la Reserva indicada no pertenece al Evento indicado, THEN THE Pasate_API SHALL responder con estado 404 sin modificar datos.

### Requirement 12: Conteos del panel del organizador

**Prioridad:** Imprescindible

**User Story:** Como organizador anfitrión, quiero ver separados los cupos externos ofrecidos, las reservas y las asistencias, con desglose por universidad, para reportar el aporte al ODS 4 sin mezclar cifras.

#### Acceptance Criteria

1. WHEN el Organizador_Anfitrion abre el panel de un Evento, THE Pasate_Web SHALL mostrar como tres valores separados y rotulados los Cupos_Externos_Ofrecidos, las Reservas_Externas y las Asistencias_Externas.
2. WHEN el Organizador_Anfitrion abre el panel de un Evento, THE Pasate_Web SHALL mostrar un desglose por Universidad del Estudiante con las Reservas_Externas y Asistencias_Externas de cada Universidad.
3. THE Pasate_Web SHALL mostrar las Reservas_Internas y sus Asistencias en un bloque aparte, rotulado como interno, que no se suma a los valores externos.
4. THE Pasate_API SHALL calcular los Cupos_Externos_Ofrecidos de un Evento como su Cupo_Externo configurado, sin restar Reservas.
5. THE Pasate_API SHALL calcular las Reservas_Externas y las Asistencias_Externas a partir de las Reservas y Asistencias almacenadas del Evento.
6. THE Pasate_API SHALL mantener para cada Evento Asistencias_Externas menor o igual que Reservas_Externas, y Reservas_Externas menor o igual que Cupos_Externos_Ofrecidos.
7. THE Pasate_API SHALL hacer que la suma del desglose por Universidad sea igual a los totales de Reservas_Externas y Asistencias_Externas del Evento.
8. WHEN el Organizador abre el resumen de Mis eventos, THE Pasate_Web SHALL mostrar los totales de Cupos_Externos_Ofrecidos, Reservas_Externas y Asistencias_Externas de todos los Eventos de su Club, con el mismo desglose por Universidad.
9. WHEN el Organizador_Anfitrion registra una Asistencia, THE Pasate_Web SHALL mostrar los conteos actualizados del Evento sin recargar manualmente la página.

### Requirement 13: Vista de indicadores ODS 4

**Prioridad:** Deseable

**User Story:** Como equipo de Semana CIAP, quiero ver los indicadores agregados por universidad, para explicar en la demo cuánta movilidad entre universidades genera Pásate.

#### Acceptance Criteria

1. WHEN una Sesion válida abre la Vista_Indicadores, THE Pasate_Web SHALL mostrar por cada Universidad, en su rol de anfitriona, los Cupos_Externos_Ofrecidos, las Reservas_Externas recibidas y las Asistencias_Externas recibidas en sus Eventos.
2. WHEN una Sesion válida abre la Vista_Indicadores, THE Pasate_Web SHALL mostrar por cada Universidad, en su rol de visitante, las Reservas_Externas y Asistencias_Externas hechas por sus Estudiantes en Eventos de otras Universidades.
3. THE Pasate_Web SHALL rotular cada indicador con una definición de una línea que diferencie cupo ofrecido, reserva y asistencia.
4. THE Pasate_API SHALL hacer que la suma de Reservas_Externas recibidas por todas las Universidades sea igual a la suma de Reservas_Externas hechas por los Estudiantes de todas las Universidades, y lo mismo para Asistencias_Externas.
5. THE Pasate_API SHALL devolver en la Vista_Indicadores solo conteos agregados, sin nombres ni identificadores de Estudiantes.

### Requirement 14: Interfaz visual atractiva y coherente

**Prioridad:** Deseable

**User Story:** Como estudiante u organizador, quiero una interfaz clara y atractiva, para confiar en la plataforma y encontrar lo que busco sin esfuerzo.

#### Acceptance Criteria

1. THE Pasate_Web SHALL definir colores, tipografía, espaciado y radios en un único Sistema_Visual y usarlo en todas las pantallas.
2. THE Pasate_Web SHALL distinguir cada Universidad con su nombre en texto y un color propio del Sistema_Visual en tarjetas, fichas y perfiles.
3. WHILE una pantalla espera datos de la Pasate_API, THE Pasate_Web SHALL mostrar un estado de carga con la forma del contenido esperado.
4. WHEN una lista no tiene elementos, THE Pasate_Web SHALL mostrar un estado vacío con un texto que explique la situación y una acción siguiente.
5. IF la Pasate_API no responde o devuelve un error inesperado, THEN THE Pasate_Web SHALL mostrar un mensaje de error en español con una opción para reintentar.
6. WHEN una acción de reservar, publicar, guardar perfil o marcar Asistencia termina, THE Pasate_Web SHALL mostrar una confirmación o un error visible sin que el usuario cambie de pantalla.
7. THE Pasate_Web SHALL mostrar en el Catalogo y en la Ficha_Evento el Estado_Elegibilidad como una etiqueta con texto e icono.

### Requirement 15: Experiencia móvil y accesible

**Prioridad:** Imprescindible

**User Story:** Como estudiante que usa el celular entre clases, quiero que Pásate funcione bien en una pantalla pequeña, para reservar en pocos toques.

#### Acceptance Criteria

1. THE Pasate_Web SHALL permitir completar registro, inicio de sesión, Catalogo, Ficha_Evento, Reserva, Mis_Reservas, Mi_Perfil, Perfil_Publico_Club, Perfil_Privado_Club, publicación de Evento, marca de Asistencia y Panel_Organizador en un viewport de 360 px de ancho sin desplazamiento horizontal.
2. THE Pasate_Web SHALL dar a cada botón, enlace y control de formulario un área táctil de al menos 44 × 44 px.
3. THE Pasate_Web SHALL asociar a cada campo de formulario una etiqueta visible y mostrar cada error de validación junto al campo que lo provocó.
4. THE Pasate_Web SHALL mostrar todas las fechas y horas en Zona_Horaria_Guayaquil.
5. THE Pasate_Web SHALL mantener un contraste mínimo de 4.5:1 entre el texto normal y su fondo.
6. THE Pasate_Web SHALL permitir usar todas las acciones con teclado y mostrar un indicador de foco visible.

### Requirement 16: Infraestructura en AWS con buenas prácticas

**Prioridad:** Imprescindible

**User Story:** Como equipo, quiero que Pásate corra sobre servicios de AWS definidos como código y con buenas prácticas, para desplegarlo, auditarlo y eliminarlo de forma repetible y sin costos inesperados.

#### Acceptance Criteria

1. THE Infraestructura_AWS SHALL definir todos los recursos de Pásate con AWS CDK en TypeScript dentro del repositorio.
2. THE Infraestructura_AWS SHALL publicar la Pasate_Web en AWS Amplify Hosting.
3. THE Infraestructura_AWS SHALL exponer la Pasate_API mediante Amazon API Gateway HTTP API con integraciones a funciones AWS Lambda en Node.js.
4. THE Infraestructura_AWS SHALL proteger todas las rutas de la Pasate_API, salvo la ruta de estado de salud, con un autorizador JWT asociado al Servicio_Identidad.
5. THE Infraestructura_AWS SHALL crear el Servicio_Identidad como un User Pool de Amazon Cognito con un cliente de aplicación público sin secreto, con revocación de tokens habilitada y con prevención de errores de existencia de usuario.
6. THE Infraestructura_AWS SHALL crear las tablas del Almacen_Datos en Amazon DynamoDB con capacidad bajo demanda y cifrado en reposo.
7. THE Infraestructura_AWS SHALL otorgar a cada función Lambda solo las acciones de DynamoDB que usa, limitadas a las tablas e índices que necesita.
8. THE Infraestructura_AWS SHALL limitar la tasa de solicitudes de la Pasate_API con límites de ráfaga y de tasa configurados en API Gateway.
9. THE Infraestructura_AWS SHALL fijar una retención de 14 días en los grupos de logs de Lambda y API Gateway.
10. THE Pasate_API SHALL omitir de los logs tokens, contraseñas, correos y nombres de personas.
11. THE Infraestructura_AWS SHALL configurar en Amplify Hosting las cabeceras Content-Security-Policy, Strict-Transport-Security, X-Content-Type-Options y una política frame-ancestors que impida incrustar la Pasate_Web.
12. THE Infraestructura_AWS SHALL crear un presupuesto de AWS Budgets con alerta por correo al 80 % de un monto mensual configurable, con valor por defecto de 5 USD.
13. THE Infraestructura_AWS SHALL crear alarmas de Amazon CloudWatch que envíen un correo cuando la Pasate_API devuelva respuestas 5xx o las funciones Lambda registren errores dentro de un periodo de 5 minutos.
14. THE Infraestructura_AWS SHALL etiquetar todos los recursos con las etiquetas Proyecto=Pasate y Entorno.
15. THE Infraestructura_AWS SHALL permitir eliminar todos los recursos de Pásate con un único comando documentado.
16. THE Infraestructura_AWS SHALL empaquetar en las funciones Lambda el mismo Modulo_Reglas que usa el Entorno_Local.
17. THE Infraestructura_AWS SHALL tener un costo mensual estimado menor a 1 USD para el volumen de la demo, verificado antes de cada despliegue.

### Requirement 17: Entorno local y configuración

**Prioridad:** Imprescindible

**User Story:** Como equipo, quiero ensayar la demo completa en local con datos precargados y las mismas reglas que en AWS, para no depender del despliegue durante el desarrollo ni en un ensayo.

#### Acceptance Criteria

1. THE Entorno_Local SHALL arrancar la Pasate_Web, la Pasate_API, la Identidad_Local y un Almacen_Datos local con los datos del Demo_Seed mediante los comandos documentados en el README, sin credenciales de AWS ni servicios de pago.
2. THE Entorno_Local SHALL usar el mismo Modulo_Reglas para permisos, elegibilidad, cupos, asistencia y conteos que las funciones Lambda.
3. THE Identidad_Local SHALL aplicar los mismos Dominios_Permitidos y la misma asignación de Rol Estudiante que el Disparador_Preregistro y el Disparador_Postconfirmacion.
4. THE Pasate_API SHALL leer la configuración y cualquier credencial desde variables de entorno.
5. THE Entorno_Local SHALL incluir en el repositorio solo un archivo de variables de ejemplo con valores de marcador, sin claves ni credenciales reales.
6. IF la Pasate_API arranca con la Identidad_Local activada fuera del Entorno_Local, THEN THE Pasate_API SHALL detener el arranque con un mensaje de error.

### Requirement 18: Pruebas automatizadas repetibles

**Prioridad:** Imprescindible

**User Story:** Como revisor con Codex CLI, quiero pruebas que se repitan con un comando, para verificar reglas y diffs sin preparar nada a mano.

#### Acceptance Criteria

1. THE Test_Suite SHALL ejecutarse con un único comando documentado en el README, contra el Entorno_Local y sin acceso a AWS ni a otra red externa.
2. THE Test_Suite SHALL incluir al menos una prueba por cada Motivo_Restriccion.
3. THE Test_Suite SHALL incluir una prueba en la que al menos dos solicitudes simultáneas compiten por el último Cupo_Externo y exactamente una obtiene la Reserva.
4. THE Test_Suite SHALL incluir una prueba en la que un Estudiante_Interno no puede consumir el Cupo_Externo.
5. THE Test_Suite SHALL incluir una prueba en la que una segunda marca de Asistencia no cambia los conteos.
6. THE Test_Suite SHALL incluir una prueba en la que valores de Universidad o Rol enviados por el cliente, en el registro, en el perfil o en una Reserva, no cambian la decisión de la Pasate_API.
7. THE Test_Suite SHALL incluir una prueba en la que un Organizador de otro Club no puede ver reservas, marcar Asistencias ni editar el perfil de un Club ajeno.
8. THE Test_Suite SHALL incluir pruebas en las que el Disparador_Preregistro rechaza un dominio fuera de los Dominios_Permitidos y el Disparador_Postconfirmacion asigna la Universidad del dominio y el Rol Estudiante.
9. THE Test_Suite SHALL incluir pruebas de aserciones de AWS CDK que verifiquen el autorizador JWT, la capacidad bajo demanda de DynamoDB, la retención de logs y los permisos IAM limitados de cada función Lambda.
10. THE Test_Suite SHALL incluir una prueba de extremo a extremo del flujo: publicar un Evento, ver el rechazo de un Estudiante de UG en un Evento Solo_Propia de ESPOL, reservar en un Evento con UG invitada, marcar la Asistencia y verificar los conteos del panel.

### Requirement 19: README de entrega

**Prioridad:** Imprescindible

**User Story:** Como jurado, quiero un README que me permita arrancar, probar y entender Pásate en minutos.

#### Acceptance Criteria

1. THE README SHALL incluir los comandos para instalar dependencias, arrancar el Entorno_Local y restablecer los datos demo.
2. THE README SHALL incluir la lista de Cuentas_Demo con su Universidad, Rol y Club, y la forma de obtener su contraseña en el Entorno_Local.
3. THE README SHALL explicar cómo registrar un Estudiante nuevo con los Dominios_Permitidos.
4. THE README SHALL incluir un diagrama de la arquitectura en AWS y una descripción de cómo el Entorno_Local la reproduce.
5. THE README SHALL incluir los comandos para desplegar y eliminar la Infraestructura_AWS, ejecutar la Prueba_Humo, el costo esperado y el aviso de que el despliegue requiere aprobación.
6. THE README SHALL incluir un guion de demo de 5 minutos o menos que recorra el flujo obligatorio con la Interfaz_Estudiante y la Interfaz_Organizador.
7. THE README SHALL incluir los límites del MVP y la lista de funciones pospuestas para enero.
8. THE README SHALL incluir el comando para repetir la Test_Suite y qué cubre cada grupo de pruebas.
9. THE README SHALL indicar que clubes, cuentas y eventos son de demostración y que no hay alianzas ni participantes confirmados.

### Requirement 20: Formato único de respuestas de error

**Prioridad:** Imprescindible

**User Story:** Como desarrollador de la web y revisor, quiero que todos los errores de la API tengan la misma forma, para mostrarlos al usuario y probarlos sin casos especiales.

#### Acceptance Criteria

1. IF la Pasate_API responde con un estado 4xx o 5xx, THEN THE Pasate_API SHALL devolver una Respuesta_Error con `codigo` estable en mayúsculas, `mensaje` en español e `idSolicitud`.
2. IF la Pasate_API rechaza datos por validación, THEN THE Pasate_API SHALL incluir en la Respuesta_Error la lista `campos` con el nombre de cada campo inválido y su mensaje.
3. IF la Pasate_API rechaza una Reserva por un Motivo_Restriccion, THEN THE Pasate_API SHALL usar ese Motivo_Restriccion como `codigo` de la Respuesta_Error.
4. IF ocurre un error no previsto, THEN THE Pasate_API SHALL responder con estado 500 y `codigo` ERROR_INTERNO, sin trazas ni detalles internos en la Respuesta_Error.
5. THE Pasate_API SHALL registrar en los logs el `idSolicitud` de cada Respuesta_Error para relacionar el error visto por el usuario con su causa.

### Requirement 21: Rendimiento y verificación en AWS

**Prioridad:** Deseable

**User Story:** Como equipo, quiero metas de rendimiento medibles y una verificación automática tras desplegar, para saber que la demo en AWS funciona igual que en local.

#### Acceptance Criteria

1. WHILE la Pasate_API está desplegada en AWS, THE Pasate_API SHALL responder a la creación de Reserva con un percentil 95 menor a 1 segundo en una serie de 50 solicitudes secuenciales posteriores a una solicitud de calentamiento.
2. WHILE la Pasate_Web está desplegada en Amplify Hosting, THE Pasate_Web SHALL obtener una puntuación de rendimiento de Lighthouse en modo móvil de al menos 80 en el Catalogo.
3. THE Pasate_Web SHALL entregar en la carga inicial un JavaScript de 200 KB o menos comprimido con gzip, verificado en el build.
4. WHEN se ejecuta la Prueba_Humo tras un despliegue, THE Prueba_Humo SHALL iniciar sesión con una Cuenta_Demo de Estudiante en el Servicio_Identidad, reservar un Evento habilitado y verificar que los conteos del Panel_Organizador reflejan esa Reserva.
5. IF un paso de la Prueba_Humo falla, THEN THE Prueba_Humo SHALL terminar con código de salida distinto de 0 e indicar el paso fallido.
6. WHEN la Prueba_Humo termina, THE Prueba_Humo SHALL ejecutar el restablecimiento de datos demo.
