# cordoba-pipeline

Descarga los datos abiertos de Córdoba y escribe la ciudad en `public/world`. Hace falta
[uv](https://docs.astral.sh/uv/); se encarga él de Python y de las dependencias.

```bash
uv run cordoba-pipeline                # descarga lo que falte y construye todo
uv run cordoba-pipeline --no-download  # solo con lo que ya está en la caché
uv run cordoba-pipeline --no-photos    # sin volver a escribir las fotos aéreas
```

Las descargas se guardan en `pipeline/.cache` (unos 2,5 GB) y no se repiten. Para actualizar una fuente, borra su
fichero de `.cache/raw`.

## Las fachadas

Es un paso aparte, porque tarda horas y necesita una tarjeta gráfica. Sin él la ciudad se construye igual: las fachadas
se deducen del año, el uso y la foto aérea.

```bash
uv run cordoba-photos                  # las fotos del Catastro, del centro hacia fuera
uv sync --group vision                 # los modelos (varios GB)
uv run cordoba-facades                 # los lee: unas 5 fotos por segundo
uv run cordoba-pipeline --no-download  # y viste la ciudad
```

El Catastro limita las peticiones por hora. `cordoba-photos` hace una cada segundo y medio y para en cuanto el servicio
dice que no: espera una hora y vuelve a lanzarlo, que sigue donde estaba. **No lo aceleres ni lances varios a la vez.**

`cordoba-materials` y `cordoba-foliage` rehacen `public/materials`. Solo hacen falta si se cambian.

## Módulos

| Módulo | Qué hace |
| --- | --- |
| `cli.py` | Los pasos, en orden |
| `config.py` | Los límites de la ciudad, las teselas y las carpetas |
| `download.py` | Las descargas, con reintentos |
| `catastro.py`, `osm.py`, `grids.py` | Leen el Catastro, OpenStreetMap y los modelos de alturas |
| `buildings.py`, `roofs.py` | Volúmenes de los edificios y tejados inclinados |
| `addresses.py`, `fronts.py` | Los portales, los carteles y a qué da cada muro |
| `photos.py`, `facades.py`, `looks.py` | Las fotos de las fachadas, lo que se lee en ellas y el aspecto de cada edificio |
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
