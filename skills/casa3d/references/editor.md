# Guía del editor (para explicársela al usuario)

Úsala para responder "¿cómo hago…?" o para presentar el proyecto la primera vez. Explica solo lo que el usuario necesita en ese momento, con sus palabras y en pocas líneas, no la guía entera.

## Pestañas

- **Plano 2D:** el editor.
- **Modelo 3D:** la casa generada del plano.
- **2D + 3D:** los dos lado a lado. Lo que cambies en el plano se ve en el 3D.

La barra superior muestra el estado del guardado y el botón **Guardar**.

## Plano 2D

### Elegir y mover

- **Clic en un ambiente** para seleccionarlo. El panel muestra:
  - Nombre y zona.
  - Ancho y largo, eligiendo qué lado se mueve (izq./der., frente/fondo).
  - Botones para mover cada lado ±1 o ±10 cm.
- **Arrastrar una pared** la mueve, de tres formas según el selector "Al mover una pared":
  - **Toda la pared:** la pared entera con sus dos caras. Los ambientes de ambos lados se ajustan y el grosor se mantiene.
  - **Solo este ambiente:** solo el tramo que da a este ambiente. Puede quedar un quiebre.
  - **Solo el borde:** solo la cara de este ambiente, así que el muro engorda o adelgaza.
- **Arrastrar una esquina** (los cuadrados del ambiente seleccionado) la mueve libremente.
  - En el panel de la esquina se escriben X e Y exactas.
  - Ahí también están **"Hacer diagonal"** (chaflán del tamaño indicado) y **"Quitar esquina"**.
- **Imán:** al arrastrar, las paredes se alinean con las demás. Con **Alt** se arrastra sin imán.
- **Clic en una pared** del ambiente seleccionado: el panel permite moverla, cambiar su **grosor** y **agregar** elementos en ella.

### Agregar elementos en una pared

Selecciona el ambiente, haz clic en la pared y usa los botones:

- **Agregar en esta pared:** puerta, puerta de vidrio, puerta de fierro, vano sin puerta, ventana, ventana alta, paño de vidrio fijo, hornacina.
- **Empotrado:** closet, mueble bajo, mueble alto, muro colgante.

### Editar un vano (clic sobre él)

- Tipo, ancho y posición: distancia a cada extremo de la pared y a otros vanos.
- Alféizar y dintel, o "hasta el techo".
- **Puertas:**
  - Una o dos hojas, con el ancho de la primera.
  - Vidrio arriba hasta el techo.
  - Invertir la bisagra (o intercambiar las hojas).
  - Invertir el sentido de apertura.
- Se puede arrastrar a lo largo de la pared.

### Editar un empotrado (clic sobre él)

- Tipo, largo, fondo y posición, incluida la distancia a las puertas cercanas.
- Altura desde el piso y hasta dónde llega ("el techo").
- Se puede arrastrar a lo largo de la pared.

### Atajos

| Tecla | Acción |
|---|---|
| Ctrl+S | Guardar ya, con copia en el historial |
| Ctrl+Z / Ctrl+Y | Deshacer / rehacer |
| Esc | Quitar la selección |
| Supr | Borrar lo seleccionado (vano, empotrado, esquina) |
| Flechas | Mover la pared o el elemento seleccionado 1 cm (con Shift, 10 cm) |
| Alt al arrastrar | Sin imán |

### Otros botones

- **＋ Ambiente:** agrega uno nuevo en el centro de la vista.
- **Exportar / Importar JSON:** sacar o cargar una copia del plano.
- **Volver al plano inicial:** regresa al plano armado con el croquis y las fotos. Se puede deshacer.
- La tabla de **Ambientes** muestra las medidas y áreas, el área útil y el área total con muros.
  - El asterisco marca medidas máximas de ambientes irregulares.
  - Las medidas en rojo son reales, tomadas por el usuario.

## Guardado (para tranquilizar al usuario)

- **Cada cambio se guarda solo** en `data/plano.json`, en medio segundo.
- **Guardar** (Ctrl+S) además deja una copia fechada en `data/historial/`. También hay copias automáticas cada pocos minutos.
- **Si el servidor se apaga:**
  - El aviso se pone rojo y la página reintenta sola.
  - Los cambios quedan en el navegador.
  - Al volver, se usa la versión más nueva y la otra se respalda en el historial.
- **Para volver a una versión anterior:** importa el archivo que quieras de `data/historial/` con "Importar JSON".

## Modelo 3D

- **↻ Generar 3D** lo rehace con el plano actual.
- **"Actualizar solo, junto con el plano 2D"**, activo por defecto, lo rehace cada vez que el plano cambia.
- **Altura piso a techo:** se edita en el panel del 3D y se guarda en el plano.
- **Vistas:**
  - General.
  - Planta, desde arriba.
  - Fachada, de frente desde la calle.
- **Recorrer ambientes:** pone la cámara de pie dentro de cada ambiente. También se entra con **doble clic en un piso**.
- **Mouse:**
  - Arrastrar: girar.
  - Rueda: zoom.
  - Clic derecho: desplazar.
- **Capas:**
  - Techos: cielo raso, losa y, si el plano los tiene, cornisas y florones.
  - Nombres de los ambientes.
