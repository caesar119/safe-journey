# Safe Journey ⛵

Planificador de travesías: indicas puerto de salida, destino y barco, y calcula la ruta más segura y rápida con el viento, las olas y las corrientes previstos. Te dice si salir o no, cuál es la mejor ventana y qué peligros vigilar. Además responde preguntas.

## Cómo abrirlo

Con el servidor local, que lee la clave de AEMET del archivo `.env`:

```bash
node server.js          # y abre http://localhost:8000  (otro puerto: PORT=8001 node server.js)
```

El archivo `.env`, en la carpeta del proyecto, lleva una línea `AEMET_API=tu_clave`. El servidor solo escucha en `127.0.0.1`, nunca sirve `.env` ni archivos ocultos y entrega la clave a la página en `env.js`. Con la clave en `.env` el formulario ya no la pide. Puedes cambiarla sin reiniciar el servidor: basta con recargar la página.

También funciona abriendo `index.html` directamente o sin `.env`. En ese caso el formulario muestra el campo para escribir la clave.

Necesita conexión a internet: llama directamente a las APIs desde el navegador. No hay servidor ni base de datos.

## Fuentes de datos

| Fuente | Qué aporta | Clave |
|---|---|---|
| Open-Meteo Forecast | viento, rachas, visibilidad, tiempo (tormentas), lluvia, CAPE, presión | no |
| Open-Meteo Marine | altura, periodo y dirección de ola, mar de fondo, corrientes, temperatura del agua | no |
| OpenStreetMap (Overpass) | 539 puertos, puertos deportivos y marinas de la costa española (`js/ports-es.js`) | no |
| Open-Meteo Geocoding | buscar puertos o lugares que no están en la lista | no |
| AEMET OpenData | parte marítimo oficial costero y de alta mar (aguas españolas) | sí, gratuita: <https://opendata.aemet.es/centrodedescargas/altaUsuario> |
| Natural Earth 1:10m (world-atlas, jsDelivr) | línea de costa para no cruzar tierra | no |
| Open-Meteo Marine (`sea_level_height_msl`) | marea: altura del mar hora a hora, pleamares y bajamares | no |
| Esri World Ocean Base, OpenStreetMap, Esri Dark Gray | mapa base (se elige con el botón de capas) | no |
| EMODnet Bathymetry (REST y WMS) | profundidad (malla de unos 115 m, mares europeos), capa de relieve submarino y veriles | no |

La clave de AEMET va en `.env` (con `server.js`) o en el formulario. En ese caso se guarda en el `localStorage` de tu navegador. El parte se guarda 30 minutos en la sesión del navegador, y las peticiones a AEMET van de una en una, porque AEMET limita las peticiones por minuto.

## Cómo calcula la ruta

1. **Malla mar/tierra**: rasteriza la costa de Natural Earth sobre una malla de hasta unos 2.600 nodos alrededor de la travesía.
2. **Campo meteorológico**: descarga de Open-Meteo una malla de hasta 8×8 puntos, hora a hora, durante 3–7 días, y la interpola en espacio y tiempo.
3. **A\* dependiente del tiempo** con 16 rumbos posibles. El coste de cada tramo son las horas de navegación según una polar simplificada (ceñida, través, popa, calmas, motor auxiliar, olas de proa y corriente a favor o en contra), penalizadas por nivel de riesgo. Así la ruta rodea las zonas de mal tiempo cuando compensa.
4. **Simulación** milla a milla: evalúa viento, rachas, olas, mar corta, tormentas, niebla, lluvia, viento contra corriente, caída de presión, noche y agua fría frente a umbrales que dependen de la eslora, el tipo de barco y la experiencia.
5. **Ventanas**: repite el cálculo para 24 salidas (cada 3 h en las próximas 72 h) y marca la mejor.
6. **AEMET**: elige las áreas costeras y de alta mar que toca la ruta. Usa solo las subzonas por las que pasa la ruta, ubicadas con cajas aproximadas (aguas costeras de cada provincia o isla, tramos como Trafalgar o Tarifa, y alta mar: Baleares, León, Alborán, Cantábrico…). Lee la fuerza tal como la escribe AEMET («S y SW 2 a 4», «Variable 1 a 3», «temporal»), el estado de la mar (escala Douglas) y el mar de fondo, los compara con el modelo y, si el parte oficial es más exigente, prevalece.

## Limitaciones

- **Fondo:** con EMODnet la ruta evita las zonas con menos agua que calado más margen y avisa de los bajos en el trazado. Pero la malla de unos 115 m no detecta piedras aisladas, bajos pequeños ni canales de entrada a puerto, y la marea es un modelo de mar abierto (ver abajo). Fuera de Europa no hay datos de profundidad. Tampoco conoce DST ni zonas prohibidas: contrasta siempre con cartas náuticas.
- Los umbrales de riesgo son orientativos. Tú conoces tu barco y a tu tripulación.
- No soporta rutas que crucen el antimeridiano.
- Open-Meteo gratuito permite unas 600 llamadas por minuto (cada coordenada cuenta como una). Cada análisis usa unas 130.

## Archivos

`js/ports.js` (puertos principales) · `js/ports-es.js` (puertos de España, OSM) · `js/geo.js` (navegación) · `js/meteo.js` (Open-Meteo) · `js/coast.js` (costa) · `js/risk.js` (velocidad y peligros) · `js/router.js` (enrutado) · `js/tide.js` (mareas) · `js/aemet.js` (parte oficial) · `js/chat.js` (consultas) · `js/app.js` (interfaz)

## Buscar puertos

Puedes escribir el nombre como quieras: «el masnou», «port soller», «pollensa», «mao», «banus». La búsqueda ignora artículos y palabras como «port», «puerto», «club náutico» o «marina», y acepta una letra de diferencia. Si no lo encuentra, lo busca con el geocodificador de Open-Meteo. También puedes elegir el punto tocando el mapa.

Para regenerar la lista de España se consulta Overpass (`leisure=marina`, `harbour`, `seamark:type=harbour`) y se descartan los que están a más de 4 km de la costa, como embalses o puertos fluviales interiores.

## Profundidad y calado (EMODnet)

1. Indica el **calado** y el **margen bajo quilla** (1,5 m por defecto). La profundidad mínima exigida es la suma de los dos.
2. La primera vez que calculas una zona se descargan perfiles de profundidad este-oeste sobre la malla de ruta (unos 20 s; se guardan en el navegador para las siguientes veces). Se bloquea todo lo que tenga menos fondo, con un píxel de margen alrededor.
3. Una vez trazada la ruta, se comprueba con perfiles de 1000 muestras por tramo. Si toca poco fondo, se bloquea esa zona y se recalcula (hasta 5 veces).
4. El KPI «Fondo mín. en travesía» es la menor profundidad del trazado sin contar los tramos rectos de entrada y salida de puerto. Casi siempre está a pocas millas de la costa, al salir o al llegar; en mar abierto el fondo es mucho mayor, y la app lo indica.
5. Si aun así quedan bajos, salen como aviso en el mapa (triángulos), en la lista de peligros y en el KPI «Fondo mínimo». La dársena (0,5 mn alrededor de cada puerto) no se evalúa, y en el tramo recto de entrada a puerto, a menos de 3 mn del puerto, el toque se muestra como aviso informativo («Entrada a puerto», triángulo gris) que no cambia la recomendación: ese tramo no sigue la bocana real. Más allá de 3 mn se avisa con «precaución».

Capas del mapa (botón arriba a la derecha): relieve submarino EMODnet, veriles y balizamiento de OpenSeaMap.

## Mareas (Cantábrico, Galicia y Atlántico)

1. Se descarga la altura del mar en el puerto de salida y en el de llegada. Es la marea astronómica más el efecto del tiempo, en metros sobre el nivel medio. Si la carrera prevista es menor de 0,5 m, como en el Mediterráneo, se ignora.
2. En la sección **Mareas** salen las pleamares y bajamares alrededor de la salida y la llegada, con una curva de 24 h.
3. Si sales o llegas a menos de 1 h 30 min de la bajamar con más de 1,5 m de carrera, aparece el aviso «Marea» (precaución) y esa ventana puntúa peor.
4. **Fondo:** la profundidad de EMODnet se toma referida a la bajamar, como en las cartas. La ruta sigue evitando lo que no tiene agua suficiente en bajamar. En los bajos que queden se calcula el agua real a la hora de paso: la altura sobre la bajamar más baja prevista en ese punto. Si con la marea hay agua suficiente, el aviso baja a precaución («pasas solo gracias a la marea»).
5. Las corrientes de Open-Meteo, que vienen del modelo SMOC de Copernicus, ya incluyen las corrientes de marea.

Limitación: el modelo tiene unos 8 km de resolución y en rías, estuarios y dársenas la carrera real suele ser mayor. En la prueba, Santander daba 2,4 m. Confirma siempre con el anuario de mareas de Puertos del Estado o del IHM.

## Vela, motor y consumo

- En velero, cada tramo va **a vela** salvo que la vela dé menos del 90 % de tu velocidad a motor. Pasa con poco viento (menos de unos 10 kn con los valores por defecto) o en una ceñida muy cerrada. Entonces cuenta **a motor**, si tienes marcado «Motor auxiliar».
- El plan de navegación muestra en cada fila si vas a vela o a motor. El panel de recomendación da las horas de cada modo, las millas a motor y el gasoil estimado, que son las horas a motor por el consumo (L/h) que indiques.
- Con el **depósito** indicado, la app avisa si el consumo estimado más un tercio de reserva no cabe en el depósito («Combustible», peligro), o si ni siquiera cabe el consumo («no navegar»).
- Valores por defecto: velero de 10 m con 2,5 L/h y 80 L; lancha a motor con 25 L/h y 250 L. Ajústalos a tu barco: el consumo real cambia mucho con las revoluciones, la carga y la mar.
- A igualdad de condiciones, la mejor ventana para un velero es la que necesita menos motor.

## En navegación: cuaderno de bitácora y nueva ruta

Durante la travesía escribe tu posición en el chat, con una nota si quieres. Por ejemplo:

- `41 20.5N 2 35.2E viento 12 kn del E, todo bien`
- `41°20'30"N 2°35'12"E` · `43 28.1N 3 47.9W` (el oeste también vale con `O`)
- `41.342, 2.587` (decimal)

También puedes pulsar **📍 Mi posición (GPS)** o escribir **`0`** (también valen `gps` o `aquí`) para usar la ubicación del dispositivo. Solo funciona en `localhost` o con https.

Con cada posición, la app:

1. **La anota en el cuaderno de bitácora:** hora, posición, millas al destino, desvío respecto a la ruta prevista, si vas adelantado o retrasado respecto al plan, velocidad y rumbo reales desde la anotación anterior, llegada estimada y nota. El cuaderno se guarda en el navegador y se puede exportar a CSV.
2. **Recalcula la mejor ruta desde ese punto hasta el destino**, saliendo en ese momento, con la misma comprobación de fondo, mareas y vela/motor. Si el pronóstico tiene más de 3 horas, descarga uno nuevo. La nueva ruta se dibuja en el mapa junto con el rastro de las posiciones anotadas. «Volver a mi salida» recupera el plan original.

Si la posición cae fuera de la zona calculada para la travesía, se anota pero no se recalcula: pon esa posición como origen en el formulario. Si estás a menos de 0,5 mn del destino, la anota como llegada.

## Mis barcos

En «Embarcación», escribe un nombre en «Guardar este barco como» y pulsa **Guardar barco**. Se guardan el tipo, la eslora, las velocidades, el calado, el margen, el consumo, el depósito, el motor auxiliar y la experiencia. La próxima vez basta con elegirlo en **Mis barcos**. Si guardas con el mismo nombre, se actualiza. «Borrar» lo elimina. Los barcos se guardan en el navegador (`localStorage`), así que en otro navegador u ordenador no aparecen.

## Informe PDF

El botón **📄 Descargar PDF del plan**, en el panel de recomendación, monta un informe A4 de la salida que estás viendo y abre el diálogo de imprimir. Elige **Guardar como PDF**; el nombre del archivo ya viene puesto (`Safe Journey - origen a destino - fecha`).

El informe incluye la recomendación, el barco, las cifras principales, el mapa con la ruta, el reparto vela/motor y el combustible, el gráfico de viento y olas, los peligros y una **tabla de puntos de paso** (posición, rumbo, distancia y hora prevista, para pasarlos al plotter). También lleva las mareas, el parte de AEMET de las zonas de la ruta, el plan de navegación completo y, si lo hay, el cuaderno de bitácora.

## En el móvil

Safe Journey es una app web instalable (PWA):

1. Abre la dirección publicada en el navegador del móvil: Chrome en Android, Safari en iPhone.
2. **Instálala:** en Android, menú ⋮ → «Instalar aplicación» o «Añadir a pantalla de inicio»; en iPhone, Compartir → «Añadir a pantalla de inicio». Se abre a pantalla completa con el icono del velero.
3. La primera vez, escribe tu clave de AEMET en el formulario («Fuentes»). Se guarda solo en el móvil: la web publicada no lleva ninguna clave.

**Sin cobertura:** la app abre igual y el mapa muestra las zonas que ya has visto. El **cuaderno de bitácora funciona siempre**. El pronóstico y el recálculo de la ruta necesitan conexión. Si anotas sin cobertura, se guarda la anotación y se avisa de que no se ha podido recalcular.

**Anotar** (botón amarillo «📍 Anotar» de la barra inferior):

- **Posición:** se rellena con el GPS del móvil, o la escribes a mano (`41 20.5N 2 35.2E`, `41.342, 2.587`…).
- **Nota y foto:** escribe una nota y adjunta una foto de la cámara o de la galería. La foto se reduce a unos 1600 px, unos 200–300 KB, y se guarda en el móvil (IndexedDB).
- **Recalcular:** con «Recalcular la ruta desde esta posición» marcado, además se calcula la nueva ruta hasta el destino.
- **Borrar:** cada anotación se puede borrar por separado.
- **Exportar:** el CSV no incluye las fotos. Las fotos sí salen en el informe PDF.

Las anotaciones y las fotos viven en el navegador del móvil: si borras los datos del navegador o desinstalas la app, se pierden. Exporta el CSV o el PDF al terminar la travesía.

## Travesía compartida (varias personas, un mismo cuaderno)

**Al abrir la app por primera vez** te pregunta si eres **capitán** o **tripulante**, y tu nombre:

- **Capitán:** entras al formulario y preparas la travesía. Con la ruta calculada aparece el botón amarillo **«👥 Compartir con la tripulación»**, que genera el código y el QR.
- **Tripulante:** pulsas **«📷 Escanear el QR»** y apuntas al móvil del capitán, o escribes el código. Si abres el enlace de invitación, el código ya viene puesto.
- **Cambiar de rol o de nombre:** con el botón «⚓ Capitán · nombre» o «🧭 Tripulante · nombre» de la cabecera.

**El tripulante solo consulta.** No ve el formulario (puertos, salida, barco, fuentes) ni las ventanas de salida, y no puede recalcular la ruta. Ve arriba «Travesía de <capitán>» con la ruta, la salida y el código. Tiene el mapa, la recomendación, las condiciones, el PDF, el chat y el cuaderno. En el chat, «¿y si salgo…?» responde que la salida la decide el capitán. Sus posiciones se anotan en el cuaderno sin recalcular la ruta. Si pasa a capitán, sale de la travesía compartida.

El escáner usa el lector de QR del navegador; si no lo tiene (Safari en iPhone), carga jsQR.


Toda la tripulación puede anotar posiciones, notas y fotos en el mismo cuaderno, cada uno desde su móvil.

1. **Compartir:** el patrón traza la ruta, va a «Cuaderno de bitácora → Travesía compartida», escribe su nombre y pulsa **«Compartir esta travesía»**. Aparecen un código (p. ej. `7K4Q-2M9P-XC`) y un QR.
2. **Invitar:** con **«Invitar»** se envía el enlace por WhatsApp o similar. Los demás también pueden escanear el QR con la cámara.
3. **Unirse:** cada tripulante abre el enlace (el código ya viene escrito), pone su nombre y pulsa **«Unirme»**. Se carga la misma travesía (puertos, salida y barco) y el cuaderno común.

**Cómo funciona:**

- **Autor:** cada anotación lleva el nombre de quien la hizo, en el cuaderno y en el mapa. Cada uno solo puede borrar las suyas.
- **Sin cobertura:** las anotaciones quedan con ⏳ y se suben solas, con la foto, al volver la conexión.
- **Anotaciones de los demás:** llegan cada 30 segundos, al volver a la app o al pulsar «Sincronizar».
- **Informe PDF:** incluye las anotaciones y fotos de todos.

**Privacidad:** solo quien tiene el código puede ver o añadir anotaciones. No hay forma de listar las travesías. Las fotos están en una dirección pública pero imposible de adivinar, porque lleva el código y un identificador al azar.

**Servidor:** proyecto de Supabase (plan gratuito). La URL y la clave *publishable* están en `js/config.js`; son públicas por diseño. La seguridad está en `supabase/schema.sql`: las tablas están cerradas y la app solo usa funciones que exigen el código. Con 7 días sin uso, Supabase pausa el proyecto gratuito; se reactiva desde supabase.com sin perder datos.
