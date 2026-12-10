# Formato de `data/plano.json`

Léelo antes de escribir o cambiar un plano a mano. Al final hay un ejemplo completo y válido.

## Contenido

1. [Ejes y unidades](#ejes-y-unidades)
2. [Modelo: contorno, ambientes y muros](#modelo-contorno-ambientes-y-muros)
3. [Campos generales](#campos-generales)
4. [Ambientes (`rooms`)](#ambientes-rooms)
5. [Vanos (`openings`)](#vanos-openings)
6. [Empotrados (`fixtures`)](#empotrados-fixtures)
7. [Texturas disponibles](#texturas-disponibles)
8. [Ejemplo completo](#ejemplo-completo)

## Ejes y unidades

- Todo va en **metros**, con 2 o 3 decimales.
- **x** crece de izquierda a derecha, mirando la fachada desde la calle.
- **y** crece desde la fachada (y = 0) hacia el fondo de la casa.
- Lados de un ambiente:
  - `s` (frente): el lado de y menor, hacia la calle.
  - `n` (fondo).
  - `w` (izquierda): el lado de x menor.
  - `e` (derecha).

El 3D pone la fachada en el lado de y mínima, así que el frente de la casa debe quedar en y ≈ 0.

## Modelo: contorno, ambientes y muros

- **`footprint`:** el contorno exterior de la casa, con los muros exteriores incluidos.
- **`rooms[].poly`:** el interior libre de cada ambiente, de cara de muro a cara de muro.
- **Los muros no se guardan:** son lo que queda entre el contorno y los ambientes.
  - Su grosor es la separación entre polígonos. Por ejemplo, 0.15 m entre dos ambientes es un tabique, y 0.25 m entre un ambiente y el contorno es un muro perimetral.
  - Si dos ambientes se tocan (separación 0), no hay muro entre ellos: es un espacio corrido.
- **Orientación:** los polígonos pueden escribirse en cualquier sentido. Al normalizar, los ambientes quedan antihorarios y el contorno horario.
- **Encuentros en T:** cuando un tabique llega a un muro, los ambientes de cada lado terminan en la cara del tabique. El hueco del tabique queda enfrente del ambiente del otro lado, y eso es correcto.

## Campos generales

| Campo | Qué es |
|---|---|
| `name` | Nombre del proyecto. Se muestra en la barra superior. |
| `height` | Altura de piso a techo en m. Por defecto 2.60. |
| `notes` | Texto libre que se muestra en el panel, por ejemplo "Medidas reales: sala 3.50 × 4.20; el resto estimado". |
| `facadeColor` | Color de la fachada en el 3D, por ejemplo `"#d39d92"`. |
| `ceilingDeco` | Acabados del techo en el 3D: `{ "cornice": true, "rosette": true, "corners": true }`. Son la cornisa de yeso, el florón al centro con foco y los adornos en las esquinas. Ponlos solo si las fotos los muestran. |
| `footprint` | Lista de puntos `[x, y]` del contorno. |
| `rooms`, `openings`, `fixtures` | Se describen abajo. |
| `applied`, `savedAt`, `version` | Los escribe la app. No los toques. |

## Ambientes (`rooms`)

```json
{ "id": "dorm", "name": "Dormitorio principal", "zone": "intimo", "poly": [[0.25, 0.25], [3.6, 0.25], [3.6, 4.4], [0.25, 4.4]] }
```

| Campo | Qué es |
|---|---|
| `id` | Corto, sin espacios ni tildes, único. Ejemplos: `sala`, `dorm`, `bano2`. Los vanos lo usan para anclarse. |
| `name` | Nombre visible. |
| `zone` | Uno de estos valores:<br>• `social`: sala, comedor, entrada.<br>• `intimo`: dormitorios, estudio.<br>• `servicio`: cocina, baños, pasadizos.<br>• `exterior`: patio, lavandería abierta.<br>• `ajeno`: algo dentro del contorno que no es de la casa, como la escalera de un vecino. Se achura y no suma al área útil. |
| `poly` | Polígono interior. Las diagonales y los quiebres se permiten. |
| `open` | `"sky"`: sin techo, como un patio o pozo de luz. `"poly"`: techo de policarbonato con viguetas. |
| `mini` | `true` en ambientes chicos, como un hall o una entrada: sin área en el rótulo, sin florón y sin etiqueta 3D. |
| `lines` | Rótulo en varias líneas, por ejemplo `["Cuarto", "secundario"]`. |
| `real` | `[ancho, largo]` medidos de verdad. Mientras el ambiente conserve esas medidas, el plano las pinta en rojo como dato real. |
| `floor` | Textura del piso (ver la lista de abajo). Si no se indica, se usa la de su zona. |
| `wallFinish` | Enchapes desde el piso, por ejemplo `[{ "z0": 0, "z1": 1.0, "tex": "terracottaWall" }, { "z0": 1.0, "z1": 1.08, "tex": "listello" }]`. Arriba sigue la pintura. |
| `slope` | Techo inclinado, como bajo una escalera: `{ "low": "s", "lo": 1.55, "hi": 2.45 }`. `low` es el lado más bajo y `lo` y `hi` son las alturas. |

## Vanos (`openings`)

Un vano atraviesa el muro: puerta, ventana, arco o paño de vidrio. Se ancla a un borde de **un** ambiente y corta todo el grosor del muro, hasta el ambiente o el exterior del otro lado.

- **Muros exteriores:** ánclalo al ambiente de adentro.
- **Muros entre dos ambientes:** sirve cualquiera de los dos. `swing: "in"` abre hacia el ambiente de anclaje.

### Formato para escribirlo a mano: coordenadas absolutas

```json
{ "room": "sala", "side": "s", "a": 0.9, "b": 1.85, "type": "door", "hinge": "lo", "swing": "in" }
```

- **`side`:** el lado del ambiente donde va el vano.
- **`a` y `b`:** dónde empieza y termina el vano sobre ese lado. Son coordenadas **x** si el lado es `s` o `n`, y coordenadas **y** si es `w` o `e`. El tramo tiene que caer dentro de un borde de ese lado. Si no cae, `npm run validar` dice qué bordes hay.
- **`hinge`:** `"lo"` pone la bisagra en el extremo de coordenada menor y `"hi"` en el de coordenada mayor.

Al normalizar, `npm run validar -- --normalizar` o el editor lo convierten al formato anclado: `{ "id": "op-3", "room": "sala", "edge": 0, "t": 0.65, "w": 0.95, "hinge": "start" | "end", … }`. Ahí `t` es la distancia desde el inicio del borde. Los dos formatos pueden convivir en un mismo archivo.

### Tipos

Si no indicas `sill` o `head`, se toman los valores por defecto de esta tabla.

| `type` | Qué es | Ancho | `sill` | `head` |
|---|---|---|---|---|
| `door` | Puerta | 0.80 | 0 | 2.10 |
| `glassdoor` | Puerta de vidrio | 0.85 | 0 | 2.10 |
| `irondoor` | Puerta de fierro con vidrio y abanico | 0.90 | 0 | 2.20 |
| `opening` | Vano sin puerta o arco | 0.90 | 0 | 2.10 |
| `window` | Ventana (marco, vidrio, parante) | 1.20 | 1.00 | 2.20 |
| `highwindow` | Ventana alta | 0.80 | 1.80 | 2.40 |
| `glasspanel` | Paño de vidrio fijo | 0.60 | 0 | `null` (hasta el techo) |
| `niche` | Hornacina: rebaja el muro sin atravesarlo | 0.80 | 1.10 | 1.90 |

### Campos opcionales

- **`sill`:** alféizar, en m desde el piso.
- **`head`:** dintel, en m. `null` lo lleva hasta el techo. Nunca pasa del techo.
- **`hinge` y `swing`:** solo para puertas. `swing` es `"in"` (abre hacia el ambiente) o `"out"`.
- **`leaves: [a, b]`:** puerta de dos hojas de distinto ancho. `a` es la hoja del inicio del borde y la suma debe dar el ancho.
- **`glassTop: true`:** vidrio sobre la puerta hasta el techo, sin muro.
- **`grille: true`:** reja exterior en una ventana.
- **`depth`:** fondo de la hornacina. Por defecto 0.12.

## Empotrados (`fixtures`)

Son elementos fijos pegados a una pared, hacia dentro del ambiente, que no atraviesan el muro. Se escriben igual que los vanos, en formato absoluto (`side`, `a`, `b`) o anclado (`edge`, `t`, `w`).

```json
{ "room": "dorm", "side": "e", "a": 0.6, "b": 2.4, "type": "closet", "depth": 0.6, "z0": 0, "z1": null }
```

| `type` | Qué es | Valores por defecto |
|---|---|---|
| `closet` | Closet empotrado, de piso a techo | Fondo 0.60. El 3D lo arma con puertas de ~0.55 m y maleteros. |
| `lowcab` | Mueble bajo con tablero | Fondo 0.60, alto 0.90. |
| `highcab` | Mueble alto | Fondo 0.35, de 1.50 a 2.20. |
| `dropwall` | Muro colgante: baja del techo y cruza el ambiente | Espesor `w` 0.15, borde inferior `z0` 2.10. `depth: "across"` lo lleva hasta la pared de enfrente. |

En `z1`, el valor `null` significa "hasta el techo".

## Texturas disponibles

Estas claves vienen de `src/textures.js` y sirven para `floor` y para los `tex` de `wallFinish`:

- **Porcelanato imitación madera:**
  - `woodGrey`: gris.
  - `woodLight`: claro.
  - `woodRustic`: rústico.
  - `woodDark`: oscuro.
- **Cerámicos:**
  - `terracotta`: cerámico rojizo, para pisos.
  - `terracottaWall`: cerámico rojizo, para pared.
  - `beigeWall`: cerámico beige de pared.
  - `listello`: cenefa.
  - `greyTile`: gris.
  - `greyWall`: gris de pared.
  - `whiteTile`: blanco.
- **Otros:**
  - `cement`: cemento pulido.
  - `stone`: piedra laja.
  - `pasaje`: baldosa clara de exterior.

Para agregar una textura, súmala en `makeTextures()` de `src/textures.js` con una de las funciones que ya existen: `planks`, `tiles`, `solid` o `stone`.

## Ejemplo completo

Una casa de 8 × 10 m con muros perimetrales de 0.25 y tabiques de 0.15. Es la que trae la plantilla.

```json
{
  "name": "Casa de ejemplo",
  "height": 2.6,
  "notes": "Medidas reales: frente 8.00 m. El resto, estimado del croquis.",
  "footprint": [[0, 0], [8, 0], [8, 10], [0, 10]],
  "rooms": [
    { "id": "sala", "name": "Sala comedor", "zone": "social", "poly": [[0.25, 0.25], [4.85, 0.25], [4.85, 5.0], [0.25, 5.0]] },
    { "id": "dorm", "name": "Dormitorio", "zone": "intimo", "poly": [[5.0, 0.25], [7.75, 0.25], [7.75, 3.6], [5.0, 3.6]] },
    { "id": "bano", "name": "Baño", "zone": "servicio", "floor": "whiteTile", "wallFinish": [{ "z0": 0, "z1": 1.8, "tex": "whiteTile" }],
      "poly": [[5.0, 3.75], [7.75, 3.75], [7.75, 5.6], [5.0, 5.6]] },
    { "id": "cocina", "name": "Cocina", "zone": "servicio", "poly": [[0.25, 5.15], [4.85, 5.15], [4.85, 7.6], [0.25, 7.6]] },
    { "id": "lavanderia", "name": "Lavandería", "zone": "servicio", "poly": [[5.0, 5.75], [7.75, 5.75], [7.75, 7.6], [5.0, 7.6]] },
    { "id": "patio", "name": "Patio", "zone": "exterior", "open": "sky", "poly": [[0.25, 7.75], [7.75, 7.75], [7.75, 9.75], [0.25, 9.75]] }
  ],
  "openings": [
    { "room": "sala", "side": "s", "a": 0.9, "b": 1.85, "type": "door", "hinge": "lo", "swing": "in" },
    { "room": "sala", "side": "s", "a": 2.6, "b": 4.2, "type": "window", "sill": 0.9, "head": 2.2, "grille": true },
    { "room": "dorm", "side": "s", "a": 5.7, "b": 7.1, "type": "window" },
    { "room": "dorm", "side": "w", "a": 2.6, "b": 3.4, "type": "door", "hinge": "hi", "swing": "in" },
    { "room": "bano", "side": "w", "a": 4.1, "b": 4.8, "type": "door", "hinge": "lo", "swing": "in" },
    { "room": "sala", "side": "n", "a": 2.0, "b": 3.0, "type": "opening", "head": 2.4 },
    { "room": "cocina", "side": "e", "a": 6.3, "b": 7.1, "type": "door", "hinge": "lo", "swing": "out" },
    { "room": "cocina", "side": "n", "a": 1.0, "b": 1.85, "type": "glassdoor", "hinge": "lo", "swing": "out", "glassTop": true },
    { "room": "lavanderia", "side": "n", "a": 5.8, "b": 6.9, "type": "window" }
  ],
  "fixtures": [
    { "room": "dorm", "side": "e", "a": 0.6, "b": 2.4, "type": "closet", "depth": 0.6, "z0": 0, "z1": null },
    { "room": "cocina", "side": "w", "a": 5.3, "b": 7.4, "type": "lowcab" }
  ]
}
```
