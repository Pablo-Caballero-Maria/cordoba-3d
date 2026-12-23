# Registro de cambios

Todos los cambios notables de este proyecto se anotan aquí. El formato sigue
[Keep a Changelog](https://keepachangelog.com/es-ES/1.1.0/) y las versiones,
[SemVer](https://semver.org/lang/es/).

## [Sin publicar]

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

[Sin publicar]: https://github.com/Pablo-Caballero-Maria/cordoba-3d/compare/v1.1.1...HEAD
[1.1.1]: https://github.com/Pablo-Caballero-Maria/cordoba-3d/compare/v1.1.0...v1.1.1
[1.1.0]: https://github.com/Pablo-Caballero-Maria/cordoba-3d/compare/v1.0.0...v1.1.0
[1.0.0]: https://github.com/Pablo-Caballero-Maria/cordoba-3d/releases/tag/v1.0.0
