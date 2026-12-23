# cordoba-pipeline

Descarga los datos abiertos de Córdoba y escribe la ciudad en `public/world`. Hace falta
[uv](https://docs.astral.sh/uv/); se encarga él de Python y de las dependencias.

```bash
uv run cordoba-pipeline                # descarga lo que falte y construye todo
uv run cordoba-pipeline --no-download  # solo con lo que ya está en la caché
uv run cordoba-pipeline --no-photos    # sin volver a escribir las fotos aéreas
```

Las descargas se guardan en `pipeline/.cache` (algo más de 1 GB) y no se repiten. Para actualizar una fuente, borra su
fichero de `.cache/raw`.

## Módulos

| Módulo | Qué hace |
| --- | --- |
| `cli.py` | Los pasos, en orden |
| `config.py` | Los límites de la ciudad, las teselas y las carpetas |
| `download.py` | Las descargas, con reintentos |
| `catastro.py`, `osm.py`, `grids.py` | Leen el Catastro, OpenStreetMap y los modelos de alturas |
| `buildings.py`, `roofs.py` | Volúmenes de los edificios y tejados inclinados |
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
