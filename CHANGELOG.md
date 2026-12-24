# Registro de cambios

Todos los cambios notables de este proyecto se anotan aquí. El formato sigue
[Keep a Changelog](https://keepachangelog.com/es-ES/1.1.0/) y las versiones,
[SemVer](https://semver.org/lang/es/).

## [1.3.0] - 2026-12-24

### Añadido

- Fachadas medidas en su fotografía: cada ventana, puerta, cochera, balcón, cierro y toldo donde está y del tamaño que
  tiene, y los zócalos y las franjas de pintura a su altura.
- Petos macizos y balcones acristalados, además de los de hierro, y puertas de cochera.
- Los coches aparcados que se ven en la foto aérea, donde estaban y de su color.
- Las cubiertas que no están en el Catastro: marquesinas de la estación, toldos de la feria, naves y patios cubiertos.

### Cambiado

- La foto aérea del suelo y los tejados tiene 15 cm de detalle, en vez de 25.
- El suelo es la foto aérea de verdad, sin los coches, los árboles ni las sombras que había ese día. El dibujado sigue
  en los ajustes.
- Las fachadas sin medir llevan ventanas del tamaño y a la distancia de las que se vieron en su foto o en la de al lado.
- Los colores se ven como en una fotografía: la cal es blanca a mediodía, y dorada solo al amanecer y al atardecer.
- Los árboles tienen el verde de verdad, y la copa que midió el láser: antes salía casi un metro más ancha y tapaba las
  fachadas.

### Corregido

- Faltaban edificios enteros, o parte de ellos: los de planta complicada se perdían al colocar su tejado.
- Los patios ya no tienen tejadillos casi verticales: eran muros y escalones.
- Algunas casas blancas salían azules o lilas, del color del cielo que las iluminaba en su foto.

## [1.2.0] - 2026-12-23

### Añadido

- Tejados, terrazas y patios con la forma que midió el LiDAR del IGN de 2024, con un error mediano de 6 cm.
- Cada árbol en su sitio, con su altura, su copa y su verde.
- La foto aérea de 25 cm, sin bruma ni sombras, en los tejados y en el suelo.
- El Guadalquivir refleja la ciudad, y hay hierba en parques, riberas y campo.
- Las estatuas de la ciudad, esculpidas: el Gran Capitán, Séneca, Maimónides, Averroes, Góngora, Osio y otras, y los
  triunfos de San Rafael.
- Las terrazas de los bares, con sus mesas y sombrillas donde las vio el láser.
- Fachadas según la fotografía del Catastro en toda la ciudad: 20 899 edificios, frente a 6 418.

### Cambiado

- El relieve sigue el suelo medido: taludes, rampas y orillas en su sitio.
- Las fachadas en curva son una sola pared, con sus ventanas y cornisas seguidas.
- Colores más fieles a las fotos, y oficinas con luces por plantas de noche.
- Los coches aparcados y las farolas solo están en las zonas con edificios.
- La calidad alta busca el máximo realismo a 30 imágenes por segundo, ajustando la resolución si hace falta.
- Ya no se dibuja lo que queda fuera de la vista, detrás de los edificios o de espaldas. Con el tiempo ganado, los
  árboles tienen hojas, y los balcones, rejas y toldos su relieve, casi al doble de distancia.
- Las casas encaladas son blancas aunque la foto del Catastro sea amarillenta.

### Corregido

- Si la tarjeta gráfica se queda sin memoria, el juego sigue donde estaba con menos detalle.
- El buscador avisa cuando no puede cargar las calles.
- La ciudad nueva sustituye a la que el navegador tenía guardada.
- Medio centenar de lugares estaban entre 10 y 100 metros más allá: ahora están donde los dibuja OpenStreetMap.
- Los muros que asoman por un extremo detrás de la casa de al lado ya no quedan sin dibujar.

## [1.1.1] - 2026-12-23

### Corregido

- Las fotos de los lugares y de las fachadas no se veían a partir de la segunda visita: el _service worker_ no tenía
  permiso para pedirlas.
- Los materiales y los peatones también se guardan para jugar sin conexión.

## [1.1.0] - 2026-12-23

### Añadido

- Fachadas según la fotografía del Catastro en 6 418 edificios del centro: color de muros, recercados, zócalos y
  puertas, material, balcones, rejas, toldos y tiendas. Al tocar un edificio se ve su foto.
- 21 972 portales en su sitio y con su número, y 1 944 carteles de comercios y placas de calles.
- Ventanas con profundidad y, de cerca, balcones, rejas, puertas y toldos de verdad.
- Ocho iglesias fernandinas (San Lorenzo, Santa Marina, San Miguel, San Nicolás, San Pablo, la Magdalena, San Pedro y
  Santiago), las torres del Alcázar y la Puerta de Almodóvar, por la que se puede pasar.
- Materiales fotografiados: cal, ladrillo, sillares, tejas, adoquines, chino cordobés, asfalto y hierba.
- Azoteas con antenas, depósitos, chimeneas, placas solares y aparatos de aire.

### Cambiado

- Peatones y jugador con figura y movimientos reales, en lugar de muñecos.
- Árboles con hojas, coches con carrocería y mejor luz: sombras nítidas de cerca, rincones más oscuros
  y brillo en las luces.
- Los muros distinguen entre calle, patio y medianera, así que ya no hay ventanas contra la casa de al lado.
- La muralla se abre en sus puertas y las tejas siguen la inclinación del tejado.

## [1.0.0] - 2026-12-23

### Añadido

- La ciudad de Córdoba en 3D: 23 618 edificios con la planta, la altura, el uso y el año del Catastro y el
  LiDAR, 75 988 árboles, el relieve, el Guadalquivir, las calles pintadas y la sierra de fondo.
- Monumentos modelados a mano: Mezquita-Catedral (con su sala de columnas y el Patio de los Naranjos, en los
  que se entra), Puente Romano, Calahorra, Puerta del Puente, Albolafia, Malmuerta, Corredera, Templo Romano,
  Tendillas, triunfos de San Rafael y los puentes modernos. También Medina Azahara.
- Tres formas de moverse (a pie, en coche y en dron) con teclado, ratón, mando o pantalla táctil.
- 330 lugares que descubrir, nueve rutas guiadas, niveles y rangos, buscador, mapa y minimapa.
- Sol, luna y tiempo reales, peatones, tráfico y los autobuses de AUCORSA según su horario.
- Modo foto, enlaces a una vista, tema claro y oscuro, y funcionamiento sin conexión.
- Cuentas opcionales (usuario y contraseña) para llevar la partida a varios dispositivos.
- Pipeline en Python que descarga las fuentes abiertas y escribe el mundo.

[1.3.0]: https://github.com/Pablo-Caballero-Maria/cordoba-3d/compare/v1.2.0...v1.3.0
[1.2.0]: https://github.com/Pablo-Caballero-Maria/cordoba-3d/compare/v1.1.1...v1.2.0
[1.1.1]: https://github.com/Pablo-Caballero-Maria/cordoba-3d/compare/v1.1.0...v1.1.1
[1.1.0]: https://github.com/Pablo-Caballero-Maria/cordoba-3d/compare/v1.0.0...v1.1.0
[1.0.0]: https://github.com/Pablo-Caballero-Maria/cordoba-3d/releases/tag/v1.0.0
