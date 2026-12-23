# Los datos

## Las fuentes

| Fuente                                                                                                                             | Qué se usa                          | Qué sale de ahí                                                  |
| ---------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------- | ---------------------------------------------------------------- |
| [Catastro](https://www.catastro.hacienda.gob.es/webinspire/index.html) (INSPIRE)                                                   | Edificios y sus partes              | Planta, número de pisos, uso y año                               |
| IGN, [modelo de superficies](https://wcs-mds.idee.es/mds) (LiDAR)                                                                  | Alturas de edificios y vegetación   | Altura de los edificios, inclinación de los tejados, árboles     |
| IGN, [modelo del terreno](https://servicios.idee.es/wcs-inspire/mdt)                                                               | Relieve                             | El suelo, el cauce y la sierra                                   |
| IGN, [ortofoto PNOA](https://www.ign.es/wms-inspire/pnoa-ma)                                                                       | Foto aérea                          | Color de cubiertas y suelo                                       |
| [OpenStreetMap](https://www.openstreetmap.org), extracto de [Geofabrik](https://download.geofabrik.de/europe/spain/andalucia.html) | Calles, parques, muros y mobiliario | El suelo pintado, los puentes y los grafos de tráfico y peatones |
| [Ayuntamiento de Córdoba](https://datosabiertos.cordoba.es)                                                                        | Inventarios municipales             | Lugares que descubrir y contenedores                             |
| [AUCORSA](https://mobilitydatabase.org/feeds/gtfs/mdb-2713) (GTFS)                                                                 | Líneas, paradas y horarios          | Dónde está cada autobús                                          |
| [Wikidata](https://www.wikidata.org), Wikipedia y Commons                                                                          | Textos, fechas y fotos              | Las fichas de los lugares                                        |
| [Open-Meteo](https://open-meteo.com)                                                                                               | El tiempo actual                    | Nubes, lluvia, viento y niebla                                   |

Todas menos Open-Meteo se descargan al construir la ciudad. Mientras se juega, el navegador solo pide el tiempo a Open-Meteo, las fotos
de los lugares a Wikimedia y el detalle cercano de la foto aérea al IGN.

## Qué es real y qué no

**Medido:** la posición, la planta y la altura de los edificios, el relieve, el trazado de las calles y dónde hay
árboles.

**Deducido:** la forma de los tejados, el color de los edificios (de la foto aérea y del tipo de casa) y el ancho de
las calles que no lo indican.

**Inventado:** las puertas, ventanas y balcones; los interiores, salvo el de la Mezquita, que es una
versión simplificada; los peatones y los coches; y las farolas y los coches aparcados que no están en el mapa.

Los autobuses siguen el **horario**, no su posición real: AUCORSA no la publica en estos datos. Un retraso no se ve.

## Corregir algo

Si una calle, un parque o un monumento está mal, lo mejor es corregirlo en OpenStreetMap: lo aprovecha todo el mundo y
llegará aquí al reconstruir la ciudad. Para lo demás está la plantilla «Error en el mapa».
