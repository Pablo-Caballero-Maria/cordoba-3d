# Los datos

## Las fuentes

| Fuente                                                                                                                             | Qué se usa                                   | Qué sale de ahí                                                                                                                  |
| ---------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| [Catastro](https://www.catastro.hacienda.gob.es/webinspire/index.html) (INSPIRE)                                                   | Edificios y sus partes                       | Planta, número de pisos, uso y año                                                                                               |
| Catastro, direcciones (INSPIRE)                                                                                                    | El punto y el número de cada portal          | Las puertas, en su sitio y con su número                                                                                         |
| Catastro, [fotografías de fachada](https://ovc.catastro.meh.es/OVCServWeb/OVCWcfLibres/OVCFotoFachada.svc)                         | Una foto por edificio                        | Color de muros, recercados, zócalos y puertas; material; balcones, rejas, toldos y tiendas                                       |
| IGN, [modelo de superficies](https://wcs-mds.idee.es/mds) (LiDAR)                                                                  | Alturas de edificios y vegetación            | Altura de los edificios, inclinación de los tejados, árboles                                                                     |
| IGN, [LiDAR PNOA](https://centrodedescargas.cnig.es) de 2024, 3.ª cobertura (5 puntos por metro cuadrado)                          | Nubes de puntos de la ciudad                 | La forma medida de cada tejado, terraza y patio; cada árbol, con su altura y su copa; las sombras que se quitan de la foto aérea |
| IGN, [modelo del terreno](https://servicios.idee.es/wcs-inspire/mdt)                                                               | Relieve                                      | El suelo, el cauce y la sierra                                                                                                   |
| IGN, [ortofoto PNOA](https://www.ign.es/wms-inspire/pnoa-ma)                                                                       | Foto aérea, a 15 cm                          | Los tejados y el suelo, tal como son, y el color de cada árbol                                                                   |
| [OpenStreetMap](https://www.openstreetmap.org), extracto de [Geofabrik](https://download.geofabrik.de/europe/spain/andalucia.html) | Calles, parques, muros, tiendas y mobiliario | El suelo, los puentes, los carteles y los grafos de tráfico y peatones                                                           |
| [Ayuntamiento de Córdoba](https://datosabiertos.cordoba.es)                                                                        | Inventarios municipales                      | Lugares que descubrir y contenedores                                                                                             |
| [AUCORSA](https://mobilitydatabase.org/feeds/gtfs/mdb-2713) (GTFS)                                                                 | Líneas, paradas y horarios                   | Dónde está cada autobús                                                                                                          |
| [Wikidata](https://www.wikidata.org), Wikipedia y Commons                                                                          | Textos, fechas y fotos                       | Las fichas de los lugares                                                                                                        |
| [Poly Haven](https://polyhaven.com)                                                                                                | Fotografías de materiales (CC0)              | Cal, ladrillo, sillares, tejas, adoquines, asfalto y hierba                                                                      |
| [Microsoft Rocketbox](https://github.com/microsoft/Microsoft-Rocketbox)                                                            | Figuras y movimientos (MIT)                  | Los peatones                                                                                                                     |
| [Open-Meteo](https://open-meteo.com)                                                                                               | El tiempo actual                             | Nubes, lluvia, viento y niebla                                                                                                   |

Todas menos Open-Meteo se descargan al construir la ciudad. Mientras se juega, el navegador solo pide el tiempo a
Open-Meteo, las fotos de los lugares a Wikimedia y la del edificio que se toca al Catastro.

## Los tejados y los árboles

Un avión del IGN midió la ciudad con láser en 2024: casi 500 millones de puntos en las 60 hojas que la cubren. Con ellos se
hacen celdas de medio metro, y de ahí sale todo:

- **Los tejados.** La planta que da el Catastro se corta en planos, siempre por la línea que mejor explica las alturas
  medidas, y se vuelven a juntar los que resultan ser el mismo. Así aparecen los faldones, las terrazas, los
  casetones y los patios de verdad. El error mediano es de 6 cm.
- **Las cubiertas que no están en ningún mapa.** El Catastro no tiene las marquesinas de las estaciones, los toldos de
  la feria ni muchas naves. Donde el láser ve un tejado y no hay edificio se añade uno: sobre postes si es bajo, o con
  muros si es alto.
- Lo inclinado y pequeño en lo alto de un bloque no es un tejado, sino una antena o un pretil: se deja plano. Lo mismo
  pasa en los patios con lo que mide menos de 30 m² y cae más de 35 grados: es el muro de al lado o un escalón.
- **El relieve.** El modelo del IGN suaviza taludes, rampas y orillas. Con el suelo que midió el láser, el error mediano
  baja de 23 a 4 cm.
- **Los árboles.** Cada copa que sobresale, y que en la foto es verde, es un árbol, con su altura y su anchura. La
  especie solo se conoce si está en OpenStreetMap; si no, se supone por el sitio y la silueta.
- **Las terrazas de los bares.** Lo que sobresale en una plaza y no es verde son mesas y sombrillas, y ahí se dibujan.
- Donde no hay láser se usa el modelo de superficies de 2,5 m, menos preciso.

## La foto aérea

La foto se hizo un día de sol y a través de dos kilómetros de aire. Como el juego tiene su propio sol, antes de usarla:

1. Se resta la bruma azulada, que se ve en que nada en la foto llega a ser negro.
2. Se busca dónde estaba el sol: el sitio desde el que las sombras que darían los edificios medidos coinciden con lo
   oscuro de la foto.
3. Se aclara cada sombra hasta el tono de lo que tiene al lado al sol, comparando calle con calle y tejado con tejado, y
   se igualan las dos aguas de cada tejado.
4. Se quita del suelo lo que en el juego está en tres dimensiones: los árboles, los coches y su sombra. Ese hueco toma el
   color del mismo tipo de suelo más cercano: el asfalto, del asfalto; la acera, de la acera. Lo demás se queda como
   es, con sus pasos de peatones, sus remiendos y el dibujo de sus losas. Cada foto se mira con 120 metros de sus
   vecinas, para que no se note dónde acaba una y empieza otra.

Los coches los encuentra Grounding DINO mirando la ciudad por trozos de 90 metros. Los que cree ver sobre un edificio, en
una plaza o en medio de la calzada se descartan; los demás se aparcan en el juego donde estaban, en su dirección y con su
color.

## Las fotografías de las fachadas

Tres modelos abiertos leen cada foto en el ordenador de quien construye la ciudad: OneFormer (MIT) separa el edificio de
la calle, Grounding DINO (Apache 2.0) busca puertas, ventanas y balcones, y SigLIP 2 (Apache 2.0) dice de qué es el muro
y si hay rejas o tiendas. Los colores se miden después, sin modelos: se descarta lo que está en sombra o es un hueco, y
se corrige la luz de la foto. Las cámaras suelen amarillear: el suelo de la calle, que es gris, dice cuánto hay que
quitar para que la cal vuelva a ser blanca.

### Dónde está cada ventana

Para saber dónde cae cada hueco hay que averiguar antes desde dónde se hizo la foto, que el Catastro no lo dice:

1. **Hacia dónde mira la cámara.** Las líneas de la fachada (cornisas, dinteles, jambas) se juntan en dos puntos de
   fuga, y de ellos salen su giro y su inclinación.
2. **Dónde estaba.** Se prueban miles de sitios de la calle y gana aquel desde el que la silueta de los tejados que midió
   el láser, el pie de los muros y las juntas entre casas coinciden con los de la foto. Si lo que rodea a la casa ha
   cambiado o lo tapan los árboles, se mira solo la casa. Si nada encaja bien, la foto no se usa.
3. **La fachada de frente.** Con eso se endereza la foto y cada punto son centímetros de pared. Los modelos buscan en ella
   puertas, ventanas, balcones, cierros y toldos, y el color se mide cada 10 cm de altura: así salen los zócalos y las
   franjas. Si toldos y balcones la tenían en sombra, se aclara hasta el tono del edificio entero.
4. **Lo que no se ve.** Un árbol, un coche o el borde de la foto tapan parte de casi todas las fachadas. Lo que falta se
   sigue con el ritmo de lo que se ve: las mismas ventanas, a la misma distancia y en las demás plantas.

Las casas vecinas que salen en una foto también se miden, si no tienen otra mejor.

### Lo que se guarda

- Las fotos **no se publican**: pueden salir personas, y la licencia del Catastro no lo permite. Al repositorio solo
  llegan las medidas: 24 bytes por edificio y 16 por cada hueco o balcón.
- El servicio tiene un **límite por hora**. La descarga va despacio, empieza por el centro, para al primer rechazo y
  sigue otro día donde se quedó. Están leídas las 21 414 que hay; otros 2 434 edificios no tienen foto, y su aspecto sale
  de su época y su uso.
- Una foto antigua o mal encuadrada puede dar un color equivocado. La que manda es la realidad: si ves un error, avisa.

## Qué es real y qué no

**Medido:** la posición, la planta y la altura de los edificios, la forma de sus tejados, el relieve, el trazado de las
calles, los árboles con su altura y su copa, qué muros dan a la calle y dónde están los portales y los comercios.

**Medido en una foto:** el sitio y el tamaño de las ventanas, puertas, balcones y toldos, los zócalos y las franjas de
pintura de las fachadas que se pudieron situar.

**Leído en una foto:** el color, el material, los balcones, las rejas y los zócalos de los demás edificios que la tienen.

**Deducido:** la especie de casi todos los árboles, el aspecto de los edificios sin foto (del año, el uso y la foto aérea), el ancho
de las calles que no lo indican, y las ventanas que tapan un árbol o un coche y las de los muros sin medir.

**Parecido:** las estatuas están donde dice OpenStreetMap y son de quien dice, pero su cara y su postura son las de un
modelo general.

**Inventado:** qué ventanas tienen la persiana bajada donde la foto no lo dice; lo que hay en las azoteas; los interiores, salvo el de la Mezquita,
que es una versión simplificada; los peatones y los coches; y las farolas que no están en el mapa.

Los autobuses siguen el **horario**, no su posición real: AUCORSA no la publica en estos datos. Un retraso no se ve.

## Corregir algo

Si una calle, un parque o un monumento está mal, lo mejor es corregirlo en OpenStreetMap: lo aprovecha todo el mundo y
llegará aquí al reconstruir la ciudad. Para lo demás está la plantilla «Error en el mapa».
