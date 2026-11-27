# GMT Pro

MVP inicial de GMT Pro para pádel. Las reservas usan dos canchas y turnos de 90 minutos. Los torneos tienen planificación separada: el Staff configura una o dos canchas y estima partidos de 60 minutos.

## Estructura

- `index.html`: pantallas y formularios.
- `src/styles/app.css`: estilos propios.
- `src/main.js`: arranque y navegación.
- `src/firebase/client.js`: conexión Firebase.
- `src/features/bookings/bookings.js`: grilla y reservas de pádel.
- `src/features/bookings/assistant.js`: chat web del asistente.
- `src/features/tournaments/client.js`: cartelera pública de torneos.
- `src/features/tournaments/signup.js`: inscripción manual.
- `src/features/tournaments/management.js`: edición de torneos e inscriptos.
- `src/features/tournaments/scheduling.js`: propuesta de zonas y horarios según disponibilidad.
- `src/features/tournaments/playoffs.js`: posiciones, clasificación y llaves dominicales.
- `src/features/tournaments/draw.js`: edición de horarios, resultados e impresión.
- `src/features/staff/panel.js`: acciones existentes del panel staff.
- `server/index.js`: servidor de IA; la clave se lee desde `.env` y no se entrega al navegador.

## Despliegue en Render

Este proyecto se puede publicar como un Web Service independiente. Usá `npm ci && npm run build` como comando de compilación y `npm start` como comando de inicio. El servidor entrega los archivos compilados de `dist` y escucha en el puerto que Render proporciona mediante `PORT`.

La variable `OPENAI_API_KEY` es opcional: sin ella, la app sigue ofreciendo el asistente interactivo conectado a Firebase; las respuestas de texto libre del servidor quedan desactivadas. No subas `.env` al repositorio. La carpeta `costada-sonada` pertenece a otro proyecto y se excluye de este despliegue.

## Ejecutar localmente

Requiere Node.js 18 o posterior. Desde esta carpeta:

```powershell
if (!(Test-Path .env)) { Copy-Item .env.example .env }
```

Abrí `.env` con un editor y reemplazá el texto de `OPENAI_API_KEY` por tu clave de API. No compartas esa clave ni la subas a Git.

Después ejecutá:

```powershell
npm.cmd install
npm.cmd run dev
```

Abrí la dirección local que indique Vite. El asistente IA funciona en modo 100% interactivo mediante botones y chips conectado directamente a Firestore (compatible con el plan Spark de Firebase sin necesidad de API key ni servidor de pago). Si se configura una clave de OpenAI, el servidor provee adicionalmente respuestas de texto libre.

## Acceso staff y Firebase

- En Firebase Authentication, habilitá el proveedor Google.
- VITE_GMT_STAFF_EMAIL en .env define la única cuenta que abre el panel.
- firestore.rules permite consultar disponibilidad pública y crear reservas e inscripciones, pero solo la cuenta staff puede leer teléfonos o modificar torneos.
- La cartelera consulta torneos públicos sin datos de contacto embebidos. Al abrir y guardar desde Staff un torneo antiguo, las parejas embebidas se conservan y pasan a la subcolección privada de inscripciones, permitiendo volver a publicar el torneo sin exponer teléfonos.
- Aplicá las reglas desde Firebase Console o, con Firebase CLI autenticada, ejecutá firebase deploy --only firestore:rules.

## Alcance actual

- Pádel solamente, con Cancha 1 y Cancha 2.
- Turnos de 90 minutos desde 07:30; el último turno comienza 21:00 y finaliza 22:30.
- Los torneos usan 60 minutos por partido, con una o dos canchas configuradas por Staff; no consumen ni modifican la grilla de reservas.
- Fase de zonas viernes y sábado; llaves domingo. La propuesta usa disponibilidad por pareja, y el Staff puede fijar zonas manuales y corregir horarios o canchas.
- Clasifican las tres mejores parejas de cada zona de cuatro y las dos mejores del resto. La llave se calcula con partidos ganados, diferencia de sets y diferencia de games; el enfrentamiento directo resuelve un empate de dos parejas. Si persiste un empate, el generador avisa y no crea una llave con una posición arbitraria.
- La reserva se confirma en un formulario manual. Firestore vuelve a verificar el horario al guardar.
- El nombre y teléfono de la reserva se guardan en una colección separada de los datos públicos de disponibilidad.
- Los teléfonos de inscripción de torneo se guardan en una subcolección privada, separados de la cartelera pública. Las nuevas inscripciones comienzan desde cero en cada torneo nuevo.
- El asistente IA permite a los jugadores reservar turnos de cancha e inscribirse a torneos 100% mediante botones y chips interactivos en tiempo real con Firestore, o completarlo manualmente en los formularios.

La clave de OpenAI y el correo de staff permanecen en .env; no subas ese archivo a Git. Revisá las reglas antes de usar datos reales o publicar la app.
