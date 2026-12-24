<div align="center">

<img src="src/app/icon.svg" alt="" width="88" height="88">

# Córdoba 3D

**La ciudad de Córdoba (España) entera, en el navegador, como un videojuego**: a pie, en coche o en dron.

[![CI](https://github.com/Pablo-Caballero-Maria/cordoba-3d/actions/workflows/ci.yml/badge.svg)](https://github.com/Pablo-Caballero-Maria/cordoba-3d/actions/workflows/ci.yml)
[![CodeQL](https://github.com/Pablo-Caballero-Maria/cordoba-3d/actions/workflows/codeql.yml/badge.svg)](https://github.com/Pablo-Caballero-Maria/cordoba-3d/actions/workflows/codeql.yml)
[![Cobertura](https://img.shields.io/endpoint?url=https%3A%2F%2Fraw.githubusercontent.com%2FPablo-Caballero-Maria%2Fcordoba-3d%2Fbadges%2Fcoverage.json)](https://github.com/Pablo-Caballero-Maria/cordoba-3d/actions/workflows/ci.yml)
[![Web](https://img.shields.io/website?url=https%3A%2F%2Fcordoba-3d-nine.vercel.app&label=web&up_message=en%20l%C3%ADnea)](https://cordoba-3d-nine.vercel.app)

![Next.js](https://img.shields.io/badge/Next.js-16-000000?logo=nextdotjs)
![React](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=black)
![TypeScript](https://img.shields.io/badge/TypeScript-6-3178C6?logo=typescript&logoColor=white)
![three.js](https://img.shields.io/badge/three.js-WebGL-000000?logo=threedotjs)
![Tailwind CSS](https://img.shields.io/badge/Tailwind_CSS-4-06B6D4?logo=tailwindcss&logoColor=white)
![Python](https://img.shields.io/badge/Python-3.13-3776AB?logo=python&logoColor=white)

[**Jugar ahora**](https://cordoba-3d-nine.vercel.app) · [Registro de cambios](CHANGELOG.md)

<img src="docs/img/barrio.webp" alt="La plaza de San Lorenzo por la tarde, con la iglesia, su rosetón, la fuente y los vecinos" width="820">

</div>

Cada edificio está donde está y mide lo que mide: la planta, los pisos, el uso, el año y los portales salen del
Catastro, y las alturas y los tejados, del LiDAR del IGN. Nueve de cada diez llevan además los colores y el material de
su fotografía oficial, y más de la mitad, cada ventana, puerta y balcón donde están. El suelo es la foto aérea. Un
_pipeline_ en Python convierte todo eso en teselas binarias, y la web las dibuja con three.js.

| Edificios | Con los colores de su foto | Con su fachada medida | Portales con número | Árboles | Lugares que descubrir | Superficie                                         |
| :-------: | :------------------------: | :-------------------: | :-----------------: | :-----: | :-------------------: | :------------------------------------------------- |
|  23 610   |           20 906           |        13 385         |       21 927        | 318 146 |          330          | 9 × 8 km de ciudad, más Medina Azahara y la sierra |

## Qué se puede hacer

- **Recorrerla** a pie, en coche o en dron, con teclado y ratón, mando o pantalla táctil.
- **Entrar en la Mezquita** por la Puerta del Perdón o el Postigo de los Deanes: el patio, la sala de columnas y el mihrab.
- **Descubrir** monumentos, patios, tabernas, puentes y museos, con su texto y sus fotos de Wikipedia y Commons.
- **Seguir rutas** guiadas, ganar puntos y subir de rango.
- **Tocar cualquier edificio** para saber de qué año es, cuántas plantas tiene, para qué se usa y cómo es en la
  fotografía del Catastro.
- **Ver la ciudad de ahora**: el sol en su sitio, el tiempo que hace y los autobuses según su horario.
- **Buscar** una calle o un lugar e ir hasta él, hacer fotos y compartir una vista con un enlace.
- **Jugar sin conexión** en las zonas que ya se han visitado, y guardar la partida en una cuenta opcional.

|                                El Puente Romano                                |                                 La sala de columnas                                  |
| :----------------------------------------------------------------------------: | :----------------------------------------------------------------------------------: |
| ![Un personaje cruza el Puente Romano hacia la Mezquita](docs/img/puente.webp) | ![Las arcadas rojas y blancas de la Mezquita ante el mihrab](docs/img/mezquita.webp) |
|                              **A vista de dron**                               |                                     **El mapa**                                      |
|   ![El Puente Romano, la Mezquita y el casco histórico](docs/img/dron.webp)    |        ![El plano de la ciudad con los lugares marcados](docs/img/mapa.webp)         |

## Puesta en marcha

Hace falta Node 24. El mundo ya está generado en `public/world`, así que no hace falta Python para jugar.

```bash
npm install
npm run dev        # http://localhost:3000
```

Las cuentas son opcionales: sin base de datos se juega igual y la partida se guarda en el navegador. Para activarlas,
copia `.env.example` a `.env.local` y rellena:

| Variable             | Para qué                                                                |
| -------------------- | ----------------------------------------------------------------------- |
| `MONGODB_URI`        | Cadena de conexión del clúster de MongoDB. Activa las cuentas.          |
| `MONGODB_DB`         | Nombre de la base de datos (`cordoba` si no se indica).                 |
| `BETTER_AUTH_SECRET` | Firma las sesiones. Obligatoria con `MONGODB_URI`, 32 caracteres o más. |

### Órdenes

| Orden                               | Qué hace                                                         |
| ----------------------------------- | ---------------------------------------------------------------- |
| `npm run check`                     | Tipos, ESLint, Prettier y tests                                  |
| `npm run test:coverage`             | Tests con cobertura                                              |
| `npm run build && npm run test:e2e` | Tests de extremo a extremo contra la versión de producción       |
| `npm run world`                     | Vuelve a construir la ciudad ([`pipeline/`](pipeline/README.md)) |

Los tests de extremo a extremo usan el Chromium de Playwright; `PW_EXECUTABLE_PATH` indica otro ya instalado.

## Cómo está hecho

```
pipeline/          Python: descarga las fuentes y escribe public/world
public/world/      La ciudad: teselas de 500 m, fotos aéreas, calles, lugares y autobuses
public/materials/  Cal, ladrillo, piedra, tejas, adoquines y hojas
public/people/     Los peatones y sus movimientos
scripts/           Prepara los peatones a partir de la biblioteca original
src/
  app/             Páginas, API, manifiesto y service worker de Next.js
  components/      Interfaz en React: game, hud, panels, layout, ui
  engine/          El juego con three.js, sin React: ciudad, cielo, cámara, monumentos, tráfico
  hooks/           Lo que une React con el motor
  lib/             Lógica sin React ni three.js: formato del mundo, rutas, sol, autobuses, buscador
  server/          Cuentas y partidas guardadas (MongoDB, Better Auth)
  stores/          Estado compartido (zustand)
  sw/              Service worker: jugar sin conexión
  worker/          Web Workers que montan las teselas (comlink)
tests/, e2e/       Vitest y Playwright
```

- [Arquitectura](docs/arquitectura.md): del fichero al píxel, y por qué está hecho así.
- [Los datos](docs/datos.md): las fuentes, qué sale de cada una y qué es inventado.
- [El pipeline](pipeline/README.md): cómo reconstruir la ciudad.
- [Registro de cambios](CHANGELOG.md) · [Seguridad](SECURITY.md) · [Código de conducta](CODE_OF_CONDUCT.md)

## Despliegue

Es un proyecto de Next.js normal en Vercel: se importa el repositorio y cada _push_ a `main` se publica. No necesita
ninguna variable salvo las de las cuentas. La página es estática y la ciudad se sirve desde la CDN; solo `/api` se
ejecuta en el servidor.

## Licencia y atribuciones

El código tiene licencia [MIT](LICENSE). Lo que hay en `public/world`, `public/materials` y `public/people` **no**:
conserva la licencia de sus fuentes.

- Edificios, portales, y colores y medidas de las fachadas: Dirección General del Catastro (consultado en diciembre de
  2026). Son datos transformados; las fotografías no se redistribuyen.
- Ortofoto, relieve y alturas: Instituto Geográfico Nacional, CC BY 4.0 [scne.es](https://www.scne.es).
- Calles, parques y mobiliario: © colaboradores de [OpenStreetMap](https://www.openstreetmap.org/copyright), ODbL.
- Lugares: [datos abiertos del Ayuntamiento de Córdoba](https://datosabiertos.cordoba.es).
- Autobuses: AUCORSA, a través de [Mobility Database](https://mobilitydatabase.org/feeds/gtfs/mdb-2713).
- Textos y fotos: Wikidata (CC0), Wikipedia y Wikimedia Commons (cada foto, con su licencia).
- El tiempo: [Open-Meteo](https://open-meteo.com), CC BY 4.0.
- Materiales: [Poly Haven](https://polyhaven.com), CC0. Las hojas de los árboles están dibujadas para el proyecto.
- Peatones: [Microsoft Rocketbox](https://github.com/microsoft/Microsoft-Rocketbox), [MIT](public/people/LICENSE.txt).

Ninguna de estas entidades participa en el proyecto ni lo respalda.
