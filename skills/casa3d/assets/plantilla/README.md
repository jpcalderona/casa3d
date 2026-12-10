# Plano 2D y modelo 3D de la casa

Proyecto creado con la skill **casa3d**. Es un plano editable de la casa que se ve en el navegador, con su modelo 3D generado a partir del plano.

## Cómo abrirlo

- **Windows:** doble clic en `Iniciar servidor.cmd`.
- **macOS:** doble clic en `Iniciar servidor.command`.
- **Linux:** ejecuta `./iniciar-servidor.sh`.

Luego abre en el navegador la dirección que aparece, normalmente http://127.0.0.1:5173. Deja esa ventana abierta mientras trabajas.

## Qué puedes hacer

- **Plano 2D:**
  - Arrastra paredes y esquinas, y cambia medidas en el panel.
  - Agrega ambientes, puertas, ventanas y empotrados (closets, muebles, muros colgantes).
  - Deshacer y rehacer con Ctrl+Z y Ctrl+Y.
- **Modelo 3D:**
  - Se arma solo con el plano.
  - Vistas general, de planta y de fachada.
  - Recorrido por cada ambiente y altura del techo editable.
- **2D + 3D:** el plano y el 3D lado a lado.

## Dónde quedan los datos

- `data/plano.json` es el plano actual. Cada cambio se guarda solo.
- `data/plano-inicial.json` es el plano armado con el croquis y las fotos. El botón "Volver al plano inicial" regresa a él.
- `data/historial/` guarda copias automáticas y una copia por cada vez que aprietas **Guardar** (Ctrl+S).
- `fotos/` contiene las fotos de la propiedad. En `fotos/vistas/` están las versiones reducidas y las hojas de contacto.

## Comandos

```bash
npm install                    # la primera vez
npm run dev                    # servidor en http://127.0.0.1:5173
npm run validar                # revisa data/plano.json (errores, avisos y áreas)
npm run fotos -- "ruta/fotos"  # prepara fotos y videos en fotos/vistas/
npm run check                  # capturas del 2D y 3D en screenshots/ y errores de consola
```

## Archivos

- `src/house.js`: catálogo de tipos de vanos y empotrados, zonas y plano de ejemplo.
- `src/plan-model.js`: geometría y operaciones del editor.
- `src/plan2d.js`: dibujo del plano en SVG.
- `src/view3d.js`: modelo 3D (Three.js).
- `src/textures.js`: texturas de pisos y enchapes.
- `src/migrations.js`: cambios puntuales que se aplican una vez al abrir la página.
