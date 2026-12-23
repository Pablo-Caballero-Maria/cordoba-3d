# Los datos

## Las fuentes

| Fuente                                                                                                                             | Qué se usa                                   | Qué sale de ahí                                                                            |
| ---------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------- | ------------------------------------------------------------------------------------------ |
| [Catastro](https://www.catastro.hacienda.gob.es/webinspire/index.html) (INSPIRE)                                                   | Edificios y sus partes                       | Planta, número de pisos, uso y año                                                         |
| Catastro, direcciones (INSPIRE)                                                                                                    | El punto y el número de cada portal          | Las puertas, en su sitio y con su número                                                   |
| Catastro, [fotografías de fachada](https://ovc.catastro.meh.es/OVCServWeb/OVCWcfLibres/OVCFotoFachada.svc)                         | Una foto por edificio                        | Color de muros, recercados, zócalos y puertas; material; balcones, rejas, toldos y tiendas |
| IGN, [modelo de superficies](https://wcs-mds.idee.es/mds) (LiDAR)                                                                  | Alturas de edificios y vegetación            | Altura de los edificios, inclinación de los tejados, árboles                               |
| IGN, [modelo del terreno](https://servicios.idee.es/wcs-inspire/mdt)                                                               | Relieve                                      | El suelo, el cauce y la sierra                                                             |
| IGN, [ortofoto PNOA](https://www.ign.es/wms-inspire/pnoa-ma)                                                                       | Foto aérea                                   | Color de cubiertas y suelo                                                                 |
| [OpenStreetMap](https://www.openstreetmap.org), extracto de [Geofabrik](https://download.geofabrik.de/europe/spain/andalucia.html) | Calles, parques, muros, tiendas y mobiliario | El suelo, los puentes, los carteles y los grafos de tráfico y peatones                     |
| [Ayuntamiento de Córdoba](https://datosabiertos.cordoba.es)                                                                        | Inventarios municipales                      | Lugares que descubrir y contenedores                                                       |
| [AUCORSA](https://mobilitydatabase.org/feeds/gtfs/mdb-2713) (GTFS)                                                                 | Líneas, paradas y horarios                   | Dónde está cada autobús                                                                    |
| [Wikidata](https://www.wikidata.org), Wikipedia y Commons                                                                          | Textos, fechas y fotos                       | Las fichas de los lugares                                                                  |
| [Poly Haven](https://polyhaven.com)                                                                                                | Fotografías de materiales (CC0)              | Cal, ladrillo, sillares, tejas, adoquines, asfalto y hierba                                |
| [Microsoft Rocketbox](https://github.com/microsoft/Microsoft-Rocketbox)                                                            | Figuras y movimientos (MIT)                  | Los peatones                                                                               |
| [Open-Meteo](https://open-meteo.com)                                                                                               | El tiempo actual                             | Nubes, lluvia, viento y niebla                                                             |

Todas menos Open-Meteo se descargan al construir la ciudad. Mientras se juega, el navegador solo pide el tiempo a
Open-Meteo, las fotos de los lugares a Wikimedia, la del edificio que se toca al Catastro y el detalle cercano de la
foto aérea al IGN.

## Las fotografías de las fachadas

Tres modelos abiertos leen cada foto en el ordenador de quien construye la ciudad: OneFormer (MIT) separa el edificio de
la calle, Grounding DINO (Apache 2.0) busca puertas, ventanas y balcones, y SigLIP 2 (Apache 2.0) dice de qué es el muro
y si hay rejas o tiendas. Los colores se miden después, sin modelos: se descarta lo que está en sombra o es un hueco, y
se corrige la luz de la foto.

- Las fotos **no se publican**: pueden salir personas. Al repositorio solo llegan 16 bytes por edificio con las
  conclusiones.
- El servicio tiene un **límite por hora**. La descarga va despacio, empieza por el centro, para al primer rechazo y
  sigue otro día donde se quedó. Por eso faltan barrios: ahora hay leídas 6 435 fotos, las del centro y su entorno.
- Una foto antigua o mal encuadrada puede dar un color equivocado. La que manda es la realidad: si ves un error, avisa.

## Qué es real y qué no

**Medido:** la posición, la planta y la altura de los edificios, el relieve, el trazado de las calles, dónde hay
árboles, qué muros dan a la calle y dónde están los portales y los comercios.

**Leído en una foto:** el color, el material, los balcones, las rejas y los zócalos de los edificios que la tienen.

**Deducido:** la forma de los tejados, el aspecto de los edificios sin foto (del año, el uso y la foto aérea), el ancho
de las calles que no lo indican y cuántas ventanas caben en cada muro.

**Inventado:** el reparto exacto de las ventanas; lo que hay en las azoteas; los interiores, salvo el de la Mezquita,
que es una versión simplificada; los peatones y los coches; y las farolas y los coches aparcados que no están en el mapa.

Los autobuses siguen el **horario**, no su posición real: AUCORSA no la publica en estos datos. Un retraso no se ve.

## Corregir algo

Si una calle, un parque o un monumento está mal, lo mejor es corregirlo en OpenStreetMap: lo aprovecha todo el mundo y
llegará aquí al reconstruir la ciudad. Para lo demás está la plantilla «Error en el mapa».
