# casa3d

**casa3d** es una skill para Claude Code. A partir de un croquis a mano y fotos de una casa o departamento, arma el **plano editable** y el **modelo 3D** de la propiedad, y los deja corriendo en tu navegador.

- **Plano 2D editable:** arrastra paredes y esquinas, agrega ambientes, puertas, ventanas, vanos, paños de vidrio, hornacinas, closets, muebles empotrados y muros colgantes.
- **Medidas y áreas** por ambiente, área útil y área total.
- **Modelo 3D** (Three.js) que se arma con el plano y se actualiza mientras editas:
  - Vistas general, de planta y de fachada.
  - Recorrido por cada ambiente.
  - Altura de techo editable.
  - Pisos, enchapes, cornisas y florones.
- **Vista 2D + 3D** lado a lado.
- **Guardado automático** en `data/plano.json`, con historial de copias y recuperación si el servidor se apaga.
- **Scripts de apoyo:**
  - Preparar fotos: convierte HEIC del iPhone, reduce tamaños, saca cuadros de videos y arma hojas de contacto.
  - Validar el plano: ambientes encimados, vanos fuera de su pared, ambientes sin puerta…
  - Revisión automática con capturas.

## Instalación

### Como plugin de Claude Code (recomendado)

```text
/plugin marketplace add jpcalderona/casa3d
/plugin install casa3d@casa3d
```

### Como skill personal

Copia la carpeta `skills/casa3d` de este repositorio en tu carpeta de skills:

- **Windows:** `%USERPROFILE%\.claude\skills\casa3d`
- **macOS / Linux:** `~/.claude/skills/casa3d`

```bash
git clone https://github.com/jpcalderona/casa3d.git
cp -r casa3d/skills/casa3d ~/.claude/skills/
```

### Requisitos

- [Node.js](https://nodejs.org) 18 o más reciente.
- Google Chrome o Microsoft Edge, para las revisiones con capturas.
- Opcional: [ffmpeg](https://ffmpeg.org), para sacar cuadros de videos HEVC del iPhone.

## Uso

Pídeselo a Claude con tus palabras. Por ejemplo:

- *"Usa casa3d para hacer el plano de mi casa. El croquis y las fotos están en `C:\Users\ana\Fotos\casa`. La sala mide 3.40 × 4.20 y el techo está a 2.60."*
- *"Abre el servidor de mi plano."*
- *"En el dormitorio hay un closet empotrado a la derecha de la puerta, de 60 cm de fondo y de piso a techo; agrégalo."*
- *"La puerta al patio es de vidrio, de dos hojas, con vidrio arriba hasta el techo."*

Claude crea el proyecto, prepara las fotos, levanta el plano, lo valida, revisa el 3D con capturas, abre el servidor y te dice qué medidas estimó para que las confirmes. Después editas en el navegador y le pides los cambios que quieras.

## Qué queda en tu computadora

Cada proyecto es una carpeta propia:

```text
mi-casa/
  Iniciar servidor.cmd       ← doble clic para abrir (Windows); .command en macOS
  data/plano.json            ← tu plano (se guarda solo)
  data/plano-inicial.json    ← el plano armado con el croquis y las fotos
  data/historial/            ← copias
  fotos/originales/          ← tu croquis y tus fotos
  fotos/vistas/              ← fotos reducidas y hojas de contacto
  src/                       ← la app (editor 2D, 3D)
```

Tus fotos y tu plano son tuyos: se quedan en tu carpeta. Si quieres respaldarlos en GitHub, usa un repositorio **privado**.

## Estructura de este repositorio

```text
.claude-plugin/          plugin y marketplace de Claude Code
skills/casa3d/
  SKILL.md               instrucciones para Claude
  references/            formato del plano, método de levantamiento, cambios, guía del editor
  scripts/               crear-proyecto.mjs (crear o actualizar un proyecto)
  assets/plantilla/      la app (Vite + Three.js)
```

## Licencia

MIT.
