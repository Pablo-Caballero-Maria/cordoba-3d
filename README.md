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

<img src="docs/img/puente.webp" alt="Un personaje cruza el Puente Romano hacia la Puerta del Puente y la Mezquita-Catedral" width="820">

</div>

Cada edificio está donde está y mide lo que mide: la planta, los pisos, el uso y el año salen del Catastro, y las
alturas, del LiDAR del IGN. Un _pipeline_ en Python convierte seis fuentes abiertas en teselas binarias, y la web
las dibuja con three.js. Las fachadas, en cambio, son una **recreación** a partir de esos datos, no una copia.

| Edificios | Árboles | Lugares que descubrir | Rutas | Superficie                                         |
| :-------: | :-----: | :-------------------: | :---: | :------------------------------------------------- |
|  23 618   | 75 988  |          330          |   9   | 9 × 8 km de ciudad, más Medina Azahara y la sierra |

## Qué se puede hacer

- **Recorrerla** a pie, en coche o en dron, con teclado y ratón, mando o pantalla táctil.
- **Entrar en la Mezquita** por la Puerta del Perdón o el Postigo de los Deanes: el patio, la sala de columnas y el mihrab.
- **Descubrir** monumentos, patios, tabernas, puentes y museos, con su texto y sus fotos de Wikipedia y Commons.
- **Seguir rutas** guiadas, ganar puntos y subir de rango.
- **Tocar cualquier edificio** para saber de qué año es, cuántas plantas tiene y para qué se usa.
- **Ver la ciudad de ahora**: el sol en su sitio, el tiempo que hace y los autobuses según su horario.
- **Buscar** una calle o un lugar e ir hasta él, hacer fotos y compartir una vista con un enlace.
- **Jugar sin conexión** en las zonas que ya se han visitado, y guardar la partida en una cuenta opcional.

|                                 La sala de columnas                                  |                              A vista de dron                              |                                El mapa                                |
| :----------------------------------------------------------------------------------: | :-----------------------------------------------------------------------: | :-------------------------------------------------------------------: |
| ![Las arcadas rojas y blancas de la Mezquita ante el mihrab](docs/img/mezquita.webp) | ![El Puente Romano y el casco histórico al atardecer](docs/img/dron.webp) | ![El plano de la ciudad con los lugares marcados](docs/img/mapa.webp) |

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

El código tiene licencia [MIT](LICENSE). Los datos de `public/world` **no**: conservan la licencia de sus fuentes.

- Edificios: Dirección General del Catastro.
- Ortofoto, relieve y alturas: Instituto Geográfico Nacional, CC BY 4.0 [scne.es](https://www.scne.es).
- Calles, parques y mobiliario: © colaboradores de [OpenStreetMap](https://www.openstreetmap.org/copyright), ODbL.
- Lugares: [datos abiertos del Ayuntamiento de Córdoba](https://datosabiertos.cordoba.es).
- Autobuses: AUCORSA, a través de [Mobility Database](https://mobilitydatabase.org/feeds/gtfs/mdb-2713).
- Textos y fotos: Wikidata (CC0), Wikipedia y Wikimedia Commons (cada foto, con su licencia).
- El tiempo: [Open-Meteo](https://open-meteo.com), CC BY 4.0.

Ninguna de estas entidades participa en el proyecto ni lo respalda.
