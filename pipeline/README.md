# cordoba-pipeline

Descarga los datos abiertos de Córdoba y escribe la ciudad en `public/world`. Hace falta
[uv](https://docs.astral.sh/uv/); se encarga él de Python y de las dependencias.

```bash
uv run cordoba-pipeline                # descarga lo que falte y construye todo
uv run cordoba-pipeline --no-download  # solo con lo que ya está en la caché
uv run cordoba-pipeline --no-photos    # sin volver a escribir las fotos aéreas
```

Las descargas se guardan en `pipeline/.cache` (unos 3 GB, y 4 GB más con el LiDAR) y no se repiten. Para actualizar una fuente, borra su
fichero de `.cache/raw`.

Al publicar una ciudad reconstruida hay que subir `WORLD_VERSION` en `src/lib/world/address.ts`: es lo que hace que los
navegadores descarten la que tenían guardada.

## El LiDAR

Es opcional: sin él, los tejados se deducen de un modelo de 2,5 m. Con él, tejados, patios y árboles son los que midió el
IGN en 2024. Pesa 4 GB y **se descarga a mano**, porque el Centro de Descargas no permite automatizar sus botones:

1. Entra en el [Centro de Descargas del CNIG](https://centrodedescargas.cnig.es/CentroDescargas/buscar-mapa) y busca el
   producto «LiDAR 3.ª cobertura» en la zona de Córdoba.
2. Añade los ficheros a la cesta (hasta 20 cada vez sin cuenta) y descárgalos uno a uno o todos juntos con Open Web
   Start.
3. Déjalos en `pipeline/.cache/raw/lidar`, con su nombre: `PNOA_2024_AND_343-4194_H30_NPC02.LAZ`. El nombre dice la
   esquina noroeste en kilómetros; la ciudad va de 339 a 347 y de 4191 a 4199.
4. `uv run cordoba-pipeline --no-download`. Los ficheros nuevos se leen solos y los que están a medias se saltan.

## Las fachadas

Es un paso aparte, porque tarda horas y necesita una tarjeta gráfica. Sin él la ciudad se construye igual: las fachadas
se deducen del año, el uso y la foto aérea.

```bash
uv run cordoba-photos                  # las fotos del Catastro, del centro hacia fuera
uv sync --group vision                 # los modelos (varios GB)
uv run cordoba-facades                 # lee colores y materiales: unas 5 fotos por segundo
uv run cordoba-elevations              # sitúa cada foto y mide sus huecos: unas 3 horas en total
uv run cordoba-cars                    # busca los coches de la foto aérea: media hora
uv run cordoba-pipeline --no-download  # y viste la ciudad
```

El Catastro limita las peticiones por hora. `cordoba-photos` hace una cada segundo y medio y para en cuanto el servicio
dice que no: espera una hora y vuelve a lanzarlo, que sigue donde estaba. **No lo aceleres ni lances varios a la vez.**

`cordoba-elevations` guarda lo que lleva hecho y sigue donde se quedó. Sus pasos usan toda la gráfica (hacen falta 6 GB
libres). Para repetir uno, borra su resultado de `.cache/work`: `segments/`, `anchors.pickle` o `elevations.jsonl`; y
`walls.pickle` si cambian los edificios.

`cordoba-materials` y `cordoba-foliage` rehacen `public/materials`. Solo hacen falta si se cambian.

## Módulos

| Módulo | Qué hace |
| --- | --- |
| `cli.py` | Los pasos, en orden |
| `config.py` | Los límites de la ciudad, las teselas y las carpetas |
| `download.py` | Las descargas, con reintentos |
| `catastro.py`, `osm.py`, `grids.py` | Leen el Catastro, OpenStreetMap y los modelos de alturas |
| `lidar.py`, `planes.py` | El LiDAR en celdas de medio metro y los planos de cada tejado |
| `sunlight.py` | Quita la bruma y las sombras de la foto aérea |
| `overhead.py`, `floor.py` | Los coches que se ven en ella, y el suelo sin ellos ni los árboles |
| `buildings.py`, `roofs.py` | Volúmenes de los edificios y tejados inclinados |
| `canopies.py` | Las cubiertas y naves que vio el láser y no están en el Catastro |
| `addresses.py`, `fronts.py` | Los portales, los carteles y a qué da cada muro |
| `photos.py`, `facades.py`, `looks.py` | Las fotos de las fachadas, lo que se lee en ellas y el aspecto de cada edificio |
| `scenes.py`, `camera.py`, `anchor.py` | Qué es cada punto de una foto, hacia dónde mira la cámara y dónde estaba |
| `elevations.py`, `measures.py` | Los huecos de cada fachada, en metros, y el muro al que va cada uno |
| `materials.py`, `foliage.py` | Las texturas de los materiales y las hojas |
| `ground.py`, `network.py` | El suelo pintado y los grafos de calles |
| `trees.py`, `props.py` | Árboles y mobiliario urbano |
| `places.py`, `transit.py`, `landmarks.py` | Lugares, autobuses y posición de los monumentos hechos a mano |
| `imagery.py`, `cartography.py` | La foto aérea y el plano |
| `tiles.py` | Escribe los ficheros que lee `src/lib/world/format.ts` |

## Comprobaciones

```bash
uv run ruff check . && uv run ruff format --check .
uv run ty check
uv run pytest --cov
```

Las fuentes y sus licencias están en [`docs/datos.md`](../docs/datos.md).
