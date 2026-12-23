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

Guardar cada ventana ocuparía demasiado. Cada edificio lleva 16 bytes con su aspecto (colores, material y qué tiene) y
cada muro, a qué da: calle, patio o medianera. Con eso se decide dónde va cada hueco, y se hace **dos veces**:

- `engine/materials/facade.ts` lo dibuja con un _shader_: marcos, cristales, persianas y la profundidad del hueco. Vale
  para toda la ciudad y no cuesta triángulos.
- `engine/fronts/` pone de verdad, cerca del jugador, lo que sobresale: balcones, rejas, toldos, carteles y puertas.

Las dos leen la misma tabla (`lib/world/openings.ts`, que se inyecta en el _shader_) y el mismo azar (`luck`, escrito en
TypeScript y en GLSL). Si se cambia uno hay que cambiar el otro, o los balcones dejarán de coincidir con sus ventanas.

## Los materiales

`public/materials` guarda fotos **sin color**: cada una está dividida por su media, y el gris medio significa «deja el
color como está». Así la misma cal sirve para un muro blanco y para uno albero, y el color lo ponen los datos.

## Los monumentos

Están modelados a mano, en `engine/landmarks/`, sobre la posición y el giro que da el pipeline. Las ocho iglesias
fernandinas comparten constructor (`churches.ts`): una tabla con sus medidas y las mismas piezas de cantería.

## Lo que se mueve y lo que crece

- **Peatones** (`engine/actors/people.ts`): los huesos de cada postura están en una textura, así que la tarjeta gráfica
  mueve a cientos de personas sin que el procesador calcule nada.
- **Árboles** (`engine/plants/`): tres niveles. De cerca tienen hojas; lejos son dos fotos cruzadas del mismo árbol, que
  el juego hace al arrancar.
- **Coches** (`engine/actors/vehicles.ts`): carrocerías hechas de secciones. A partir de 55 m se usa una versión con
  cinco veces menos triángulos.

## Luz

El sol sale de la hora y la fecha. Da sombra en dos distancias: una nítida alrededor de la cámara y otra para el
barrio. Después, `engine/picture.ts` oscurece los rincones y da brillo a las luces.

## Calidad gráfica

`engine/quality.ts` elige un nivel según la tarjeta gráfica y se puede cambiar en los ajustes. Hay uno más, «mínima»,
que no se ofrece: se pone solo cuando el navegador dibuja con el procesador, que es también lo que ocurre en la CI.

## Cuentas

Son opcionales. Sin `MONGODB_URI` la API lo dice y el juego sigue como invitado. Con ella, Better Auth guarda usuario y
contraseña sin pedir correo. Al entrar, la partida del navegador y la de la nube se **unen**: nunca se pierde un lugar
descubierto en ninguna de las dos.

## Sin conexión

El service worker (`src/sw/`) guarda la aplicación al instalarse y las teselas según se visitan. Una zona en la que
nunca se ha estado necesita conexión.

## Seguridad

`src/lib/security-headers.ts` pone las cabeceras de todas las respuestas. La política de contenidos solo permite código
del propio sitio y conexiones con el IGN y Open-Meteo; las fotos pueden venir también de Wikimedia y del Catastro. Admite
`'unsafe-inline'` en los _scripts_ porque las páginas son estáticas y Next.js incrusta ahí sus datos.

## Tests

- **Vitest** cubre la lógica de `lib/`, los _stores_, las colisiones, los paneles y la API de cuentas, con un MongoDB
  en memoria. El motor y los _workers_ quedan fuera de la cobertura.
- **Playwright** juega de verdad: carga la ciudad, camina, busca, abre un enlace y repite sin conexión.
- **pytest** cubre el pipeline con datos pequeños; no descarga nada.
