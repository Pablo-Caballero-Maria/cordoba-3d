# Arquitectura

El proyecto tiene dos mitades que solo comparten ficheros. `pipeline/` (Python) descarga los datos y escribe
`public/world`. La web (`src/`) los lee y los dibuja. Ninguna llama a la otra.

## Del dato al píxel

1. **El pipeline** corta la ciudad en teselas de 500 m y guarda cada una como un fichero binario comprimido.
2. **`engine/world.ts`** decide qué teselas hacen falta alrededor del jugador, primero las más cercanas.
3. **`worker/`** las descarga, las descomprime y monta sus mallas en Web Workers, para no parar el juego. Los
   resultados pasan al hilo principal sin copiarse.
4. **`engine/`** las sube a la tarjeta gráfica. Las que quedan lejos se descartan.

El formato binario se escribe en `pipeline/src/cordoba_pipeline/tiles.py` y se lee en `src/lib/world/format.ts`. Si
cambia uno, tiene que cambiar el otro; `tests/lib/world.test.ts` lee los ficheros de verdad y avisa si no encajan.

## Coordenadas

El juego usa metros. `x` crece hacia el este, `z` hacia el **sur** e `y` hacia arriba.

- El origen es el punto (343 500, 4 193 750) en EPSG:25830.
- `y` es la altura sobre el mar menos 80 m, para que el río quede cerca del cero.
- Los rumbos se miden en radianes desde el sur: 90° es el este y 180° el norte.

## React y el motor

React solo dibuja la interfaz. El juego es una clase (`engine/game.ts`) que no sabe nada de React y corre a su propio
ritmo. `hooks/useEngine.ts` la arranca y la mantiene al día, y `stores/game.ts` (zustand) lleva su estado a los
paneles unas pocas veces por segundo, no en cada fotograma.

## Las fachadas

Hay dos clases de muros:

- **Medidos en una foto.** Llevan la lista de sus huecos, balcones, toldos y franjas de pintura, en centímetros
  (`lib/world/measures.ts`). La pared se corta en zonas con un hueco y un balcón como mucho (`patchwork`), y cada
  vértice dice cuáles son. Las medidas viajan a la tarjeta gráfica en una textura, tal como vienen en la tesela.
- **Los demás.** Cada edificio lleva 24 bytes con su aspecto (colores, material, qué tiene y, si se han medido, la
  separación y el tamaño de sus ventanas) y cada muro, a qué da: calle, patio o medianera. Con eso y una cuadrícula se
  decide dónde va cada hueco.

En los dos casos se dibuja **dos veces**:

- `engine/materials/facade.ts` lo dibuja con un _shader_: marcos, cristales, persianas y la profundidad del hueco. Vale
  para toda la ciudad y no cuesta triángulos.
- `engine/fronts/` pone de verdad, cerca del jugador, lo que sobresale: balcones, rejas, toldos, carteles y puertas.

En los muros sin medir, las dos leen la misma tabla (`lib/world/openings.ts`, que se inyecta en el _shader_) y el mismo azar (`luck`, escrito en
TypeScript y en GLSL). Si se cambia uno hay que cambiar el otro, o los balcones dejarán de coincidir con sus ventanas.

Una fachada en curva llega del Catastro como muchos tramos cortos. `lib/world/bends.ts` los une para que las ventanas y
las cornisas la recorran como una sola pared.

## Los materiales

`public/materials` guarda fotos **sin color**: cada una está dividida por su media, y el gris medio significa «deja el
color como está». Así la misma cal sirve para un muro blanco y para uno albero, y el color lo ponen los datos.

## Los monumentos

Están modelados a mano, en `engine/landmarks/`, sobre la posición y el giro que da el pipeline. Las ocho iglesias
fernandinas comparten constructor (`churches.ts`): una tabla con sus medidas y las mismas piezas de cantería.

Las estatuas se **esculpen con código** (`lib/sculpt/`). Una figura es una lista de masas (músculos, telas, plumas) que
se funden donde se tocan, y un _worker_ busca la piel que las envuelve. Cada figura se esculpe una vez y se coloca donde
OpenStreetMap dice que hay una estatua. Representan a quien dicen, pero no son retratos.

## Lo que se mueve y lo que crece

- **Peatones** (`engine/actors/people.ts`): los huesos de cada postura están en una textura, así que la tarjeta gráfica
  mueve a cientos de personas sin que el procesador calcule nada.
- **Árboles** (`engine/plants/`): tres niveles. De cerca tienen hojas; lejos son dos fotos cruzadas del mismo árbol, que
  el juego hace al arrancar. Su verde es el de la foto aérea (`greens.ts`).
- **Hierba** (`engine/plants/grass.ts`): cerca de un millón de briznas alrededor del jugador. La tarjeta gráfica decide dónde crece
  cada una y de qué color, mirando las mismas imágenes que pintan el suelo.
- **Coches** (`engine/actors/vehicles.ts`): los aparcados están donde los vio la foto aérea. Son carrocerías hechas de secciones. A partir de 55 m se usa una versión con
  cinco veces menos triángulos.

## El suelo

El suelo es la foto aérea, ya sin coches, árboles ni sombras (véase [`datos.md`](datos.md#la-foto-aérea)). De cerca, el
material de cada sitio (`lib/world/stuff.ts`) le añade el grano y el relieve que no caben en 15 cm. En los ajustes se
puede cambiar por un suelo dibujado (`lib/world/paint.ts`), más nítido y menos real.

## Luz

El sol sale de la hora y la fecha. Da sombra en dos distancias: una nítida alrededor de la cámara y otra para el
barrio. Después, `engine/picture.ts` oscurece los rincones y da brillo a las luces. El revelado es el «neutro» de three.js,
el que menos cambia los colores que vienen de las fotos.

El Guadalquivir refleja la ciudad (`engine/mirror.ts`): cuando hay río delante, la escena se dibuja otra vez, a mitad de
tamaño, desde debajo del agua, y el material del agua ondula esa imagen. Solo en calidad alta y si sobra tiempo.

## Calidad gráfica

`engine/quality.ts` elige un nivel según la tarjeta gráfica y se puede cambiar en los ajustes. Hay uno más, «mínima»,
que no se ofrece: se pone solo cuando el navegador dibuja con el procesador, que es también lo que ocurre en la CI.

El realismo manda y el suelo son **30 imágenes por segundo**. Para llegar a las dos cosas:

- Cada cosa se dibuja con el detalle que se puede apreciar: la foto del suelo y los tejados de cada tesela tiene 3 072,
  1 536 o menos puntos de lado según lo lejos que esté (`pixelsFor` en `engine/world.ts`), y árboles, peatones y coches
  tienen varias formas.
- Lo que no se ve no se dibuja (véase más abajo).
- Si aun así no se llega a 30, `engine/pace.ts` baja la resolución poco a poco, hasta la mitad, y la recupera cuando
  sobra tiempo. Nunca quita cosas de la escena.
- Si la tarjeta gráfica se queda sin memoria, el juego sigue en un lienzo nuevo, donde estaba y con un nivel menos
  (`hooks/useEngine.ts`).

### Lo que no se dibuja

El tiempo que ahorran estos descartes se gasta en que lo que sí se ve tenga más detalle. Ninguno puede notarse: con el
tiempo parado, la misma vista con y sin ellos es idéntica punto por punto.

- **Fuera de la vista** (_frustum_). Las teselas son de 500 m, así que cada una se reparte en cuadros de 125 m
  (`lib/world/patches.ts`) que comparten los mismos búferes. Lo que se repite —árboles, mobiliario, balcones,
  antenas, columnas— lo dibuja `engine/flock.ts`, que ordena las copias por cuadros de terreno y las guarda en un solo
  búfer. Cada mirada descarta los suyos: la del jugador, los dos mapas de sombra y el reflejo del río; por eso la sombra
  de un árbol que está a la espalda sigue en su sitio. La hierba solo la ve el jugador, y se elige antes de cada imagen.
  Coches y peatones (`engine/sight.ts`) se dibujan si se ven ellos o su sombra.
- **Tapado por los edificios** (oclusión). `engine/horizon.ts` calcula, para 4 096 direcciones alrededor de la cámara,
  hasta qué altura tapan los muros. Lo que queda detrás y no asoma por encima se pone en una capa que la cámara no mira
  (`engine/occlusion.ts`), aunque siga dando sombra. Vale para 30 cm a la redonda, así que no hay retraso ni
  parpadeos, a diferencia de preguntar a la tarjeta gráfica. En un callejón de la Judería quita más del 95 % de los
  cuadros.
- **Caras traseras** (_backface_). Muros y tejados miran siempre hacia fuera; hay pruebas de ello en
  `tests/engine/culling.test.ts` y en el pipeline.
- **Distancia.** Cada árbol, coche y peatón tiene varias formas; el terreno lejano se dibuja con una altura de cada dos o
  de cada cuatro; los balcones, rejas y rótulos dejan de modelarse donde ya basta con pintarlos.
- **Sombras.** El mapa nítido lleva los árboles cercanos hoja a hoja; en el amplio, donde cada punto es de 24 cm, los
  sustituye su forma ligera (`LAYERS` en `engine/sun.ts`).

## Cuentas

Son opcionales. Sin `MONGODB_URI` la API lo dice y el juego sigue como invitado. Con ella, Better Auth guarda usuario y
contraseña sin pedir correo. Al entrar, la partida del navegador y la de la nube se **unen**: nunca se pierde un lugar
descubierto en ninguna de las dos.

## Sin conexión

El service worker (`src/sw/`) guarda la aplicación al instalarse y las teselas según se visitan. Una zona en la que
nunca se ha estado necesita conexión.

## Seguridad

`src/lib/security-headers.ts` pone las cabeceras de todas las respuestas. La política de contenidos solo permite código
del propio sitio y conexiones con Open-Meteo; las fotos pueden venir también de Wikimedia y del Catastro. Admite
`'unsafe-inline'` en los _scripts_ porque las páginas son estáticas y Next.js incrusta ahí sus datos.

## Tests

- **Vitest** cubre la lógica de `lib/`, los _stores_, las colisiones, los paneles y la API de cuentas, con un MongoDB
  en memoria. El motor y los _workers_ quedan fuera de la cobertura.
- **Playwright** juega de verdad: carga la ciudad, camina, busca, abre un enlace y repite sin conexión.
- **pytest** cubre el pipeline con datos pequeños; no descarga nada.
