# Levantar el plano desde un croquis y fotos

Léelo al armar el primer `data/plano.json` de una propiedad.

## Contenido

1. [Qué aporta cada fuente](#qué-aporta-cada-fuente)
2. [Paso a paso](#paso-a-paso)
3. [Medir con fotos](#medir-con-fotos)
4. [Medidas de referencia](#medidas-de-referencia)
5. [Supuestos: anotarlos y presentarlos](#supuestos-anotarlos-y-presentarlos)

## Qué aporta cada fuente

- **El croquis da la topología, no la escala:**
  - Qué ambientes hay.
  - Cuáles se tocan y por dónde se pasa de uno a otro.
  - Dónde quedan las puertas y ventanas, y cuál es el frente.

  Casi nunca está a escala. No midas sobre él más que proporciones gruesas, y solo si no hay nada mejor.
- **Las medidas reales que dé el usuario mandan.** Pide al menos una, por ejemplo el ancho del frente o el de la sala, para fijar la escala.
  - Si el usuario conoce el área total, sirve de control.
  - Si da varias, todas deben cumplirse a la vez.
- **Las fotos y los videos dan el resto:**
  - Proporciones, tamaño de vanos, alturas, alféizares.
  - Acabados: pisos, enchapes, techos, color de fachada.
  - Detalles que el croquis omite: muros en diagonal, ventanas altas, closets, desniveles.
- **Lo que no se puede saber se estima** con medidas típicas y se anota como supuesto.

## Paso a paso

1. **Inventario de fotos.**
   - Corre `npm run fotos -- fotos/originales` y mira primero las hojas de contacto `fotos/vistas/_hoja-*.jpg`.
   - Asigna cada foto a un ambiente, en una lista corta de foto → ambiente → qué se ve.
   - Abre las fotos individuales solo cuando necesites un detalle. Así el trabajo rinde y no se pierde el hilo.
2. **Topología.**
   - Con el croquis, lista los ambientes con su id y zona.
   - Anota qué ambientes son vecinos y en qué lado.
   - Anota qué puertas los conectan y qué da a la calle, al patio o al vecino.
   - Confirma el frente: el lado que da a la calle va en y ≈ 0.
3. **Ejes.** Antes de escribir polígonos, decide las líneas de muro:
   - Las x de las caras de muro de izquierda a derecha.
   - Las y desde la fachada hacia el fondo.

   Hazlo sumando anchos de ambientes y grosores de muro: perimetral ≈ 0.25, tabique ≈ 0.15. Cada fila y columna de ambientes debe sumar el ancho o el fondo total del contorno, y si no cuadra, ajusta las medidas estimadas, no las reales. Esta grilla evita la mayoría de los errores de encuentro.
4. **Contorno y ambientes.**
   - Escribe `footprint` con el contorno exterior. Puede tener entrantes y salientes, como una entrada retirada o un volado.
   - Escribe cada ambiente como el polígono interior a partir de los ejes.
   - Diagonales, quiebres y ambientes en L son válidos.
   - Usa `zone: "ajeno"` para lo que está dentro del contorno pero no es de la casa.
5. **Vanos y empotrados.**
   - Escríbelos en formato absoluto (`side`, `a`, `b`) con alféizares y dinteles estimados de las fotos.
   - Las puertas van con bisagra y sentido según las fotos o el croquis. Si no se ven, ponlas abriendo hacia dentro del ambiente y con la bisagra junto a la pared más cercana.
6. **Acabados.**
   - `floor` y `wallFinish` por ambiente, según las fotos.
   - `height` del plano.
   - `facadeColor`.
   - `ceilingDeco`, solo si se ven cornisas y florones.
   - `open` en patios y lavanderías sin techo o con policarbonato.
   - `real` en los ambientes con medida real.
   - En `notes`, qué medidas son reales.
7. **Validar.**
   - Corre `npm run validar` y corrige hasta que no queden errores.
   - Revisa cada aviso: algunos son reales (un hueco entre ambientes, una puerta que no da a ningún lado) y otros, aceptables (un muro grueso de verdad).
   - Al terminar, `npm run validar -- --inicial` normaliza el archivo y guarda la copia inicial.
8. **Revisión visual.**
   - Corre `npm run check -- --ambientes` y compara las capturas con el croquis y las fotos:
     - ¿Las puertas están del lado correcto?
     - ¿Las ventanas, a la altura que se ve?
     - ¿Los pisos y enchapes coinciden?
   - Corrige y repite, hasta 3 rondas. Lo que no se resuelva va a la lista de supuestos.

## Medir con fotos

- **Cuenta piezas.** Es lo más confiable. Las tablas del porcelanato, las baldosas y los cerámicos de pared tienen medidas estándar (ver la tabla). Contar piezas a lo largo de una pared da su largo con buena precisión.
- **Compara en el mismo plano.**
  - Una proporción solo vale entre cosas sobre la misma pared, o a la misma distancia de la cámara.
  - Por ejemplo, el ancho de una ventana contra el de la puerta de al lado.
  - No compares objetos cercanos con lejanos.
- **Alturas por fracción.**
  - Con piso y techo visibles en la misma pared, mide en la foto qué fracción de la altura ocupan el alféizar y el dintel, y multiplica por la altura piso-techo.
  - Por ejemplo, un alféizar al 75 % de 2.80 m queda en 2.10.
- **Objetos conocidos** dan escala vertical: puertas, enchufes, un árbol de Navidad de altura conocida, una persona.
- **Panorámicas y videos.** Los ángulos entre paredes y la secuencia de un recorrido ayudan a ubicar vanos que ninguna foto suelta muestra completos.
- **Verifica cerrando cuentas:**
  - La suma de anchos de una fila de ambientes más sus muros debe dar el frente.
  - El área total del contorno, menos lo ajeno, debe parecerse al área que conozca el usuario.

## Medidas de referencia

Son valores típicos de construcciones en Latinoamérica. Úsalos solo cuando no haya un dato mejor.

| Elemento | Medida típica |
|---|---|
| Muro perimetral o portante, tarrajeado | 0.23–0.25 m |
| Tabique | 0.12–0.15 m |
| Puerta interior (hoja) | 0.70 (baño) – 0.80 – 0.90 m × 2.10 m |
| Puerta de calle | 0.90–1.00 m × 2.10–2.40 m |
| Ventana | alféizar 0.90–1.10; dintel 2.10–2.20 |
| Ventana alta (baño) | alféizar 1.60–1.80 |
| Altura piso-techo | 2.40–2.60 en construcciones nuevas; 2.80–3.30 en casas antiguas |
| Porcelanato imitación madera | tablas de 0.20 × 1.20 m (también 0.15 × 0.90) |
| Porcelanato o cerámico de piso | 0.60 × 0.60, 0.45 × 0.45, 0.40 × 0.40 |
| Cerámico de pared | 0.30 × 0.30, 0.25 × 0.40, 0.30 × 0.60 |
| Contrazócalo | 0.08–0.10 m |
| Tomacorriente / interruptor | 0.30–0.40 m / 1.10–1.20 m |
| Mueble bajo de cocina | 0.90 de alto × 0.60 de fondo |
| Mueble alto de cocina | de 1.50 a 2.20 m, 0.35 de fondo |
| Closet | 0.55–0.60 de fondo |
| Inodoro / lavatorio | 0.70 de fondo / 0.50–0.60 de ancho |
| Cama de 2 plazas / queen | 1.40 × 1.90 / 1.50 × 2.00 |
| Peldaño de escalera | contrapaso 0.17–0.18, paso 0.25–0.28 |

## Supuestos: anotarlos y presentarlos

- Lleva una lista de cada medida estimada: dónde está, qué valor pusiste y de dónde sale.
- Al entregar, preséntala corta, con lo que más afecta primero, por ejemplo:

  > - La sala mide 3.50 × 4.20. Es real.
  > - El dormitorio mide 3.50 × 4.10, estimado contando 17 tablas de porcelanato. Confírmalo con una wincha.
  > - La ventana alta del baño va de 1.80 a 2.40, estimada de la foto 12.
- Pide medidas solo de lo que cambia el resultado, como anchos de ambientes o la altura del techo. No pidas lo que el usuario puede corregir arrastrando en el editor.
- Marca con `real: [ancho, largo]` los ambientes medidos y menciona en `notes` qué es real y qué es estimado.
