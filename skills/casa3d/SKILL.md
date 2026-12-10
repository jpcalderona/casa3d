---
name: casa3d
description: Levanta el plano editable de una casa o departamento a partir de un croquis (bosquejo a mano) y fotos o videos de la propiedad, y genera su modelo 3D navegable en el navegador (editor 2D en SVG + Three.js + Vite, con guardado automático en data/plano.json). Permite modificar paredes, ambientes, puertas, ventanas, vanos, closets y muebles empotrados, cambiar la altura del techo y los acabados, y levantar el servidor para verlo. Úsala siempre que el usuario quiera hacer o digitalizar el plano de su casa, pasar un croquis o unas fotos a un plano con medidas, ver su casa en 3D, mover paredes o agregar puertas, ventanas o closets a un plano, rediseñar o remodelar su vivienda sobre un plano, abrir o reiniciar el servidor de su plano, o seguir trabajando en un proyecto casa3d (carpeta con data/plano.json y src/plan-model.js), aunque no nombre la skill. También para "floor plan from a sketch or photos", "3D model of my house", "redesign my apartment layout".
---

# casa3d: plano 2D editable y modelo 3D desde un croquis y fotos

Con esta skill, el usuario termina con una página web local con dos partes:

- **Un plano 2D editable:** arrastra paredes y esquinas, agrega ambientes, puertas, ventanas y empotrados, y cada cambio se guarda solo.
- **El modelo 3D de su casa,** que se genera con el plano y se actualiza a la par.

Tu trabajo es levantar ese primer plano con buen criterio a partir de su croquis y sus fotos, dejarle el servidor corriendo y acompañarlo en los cambios siguientes sin perder nunca lo que él editó.

**Requisitos:**
- Node.js 18 o más reciente.
- Google Chrome o Microsoft Edge, para las revisiones con capturas.
- Una terminal.

En esta guía, `<skill>` es la carpeta de esta skill (la que contiene este archivo).

## Contenido de la skill

| Recurso | Para qué |
|---|---|
| `scripts/crear-proyecto.mjs` | Crea un proyecto nuevo desde la plantilla, o actualiza el código de uno existente (`--actualizar`). |
| `assets/plantilla/` | La app completa: editor 2D, 3D, guardado, servidor, scripts `validar`, `fotos` y `check`. |
| `references/levantar-plano.md` | Método para pasar del croquis y las fotos a medidas, con medidas de referencia. Léelo al armar un plano. |
| `references/formato-plano.md` | Formato exacto de `data/plano.json`, con un ejemplo. Léelo antes de escribir o editar el JSON. |
| `references/cambios.md` | Cambios con la página abierta (migraciones), interpretar pedidos, ampliar la app, cómo está hecho el 3D. |
| `references/editor.md` | Qué puede hacer el usuario en la página. Úsalo para explicárselo. |

## Primero: ¿en qué punto está el usuario?

- **No hay proyecto todavía:** sigue el [Flujo A](#flujo-a-proyecto-nuevo).
- **Ya hay un proyecto** (una carpeta con `data/plano.json` y `src/plan-model.js`):
  - Para pedir cambios al plano: [Flujo B](#flujo-b-cambios-a-un-plano-existente).
  - Para "ábrelo", "no carga" o "levanta el servidor": [Servidor](#servidor).
  - Para preguntas de cómo se usa: responde con `references/editor.md`.

## Flujo A: proyecto nuevo

1. **Reúne el material.**
   - Necesitas el croquis y las fotos o videos, en una carpeta o adjuntos.
   - Pregunta solo lo que falte y afecte el resultado, en un único mensaje corto:
     - Al menos una medida real, por ejemplo el ancho del frente o de un ambiente.
     - La altura de piso a techo, si la sabe.
     - Qué lado da a la calle.
     - El nombre que quiere para el proyecto.
   - Lo demás se estima y se anota como supuesto. No hace falta tener todo para empezar.

2. **Crea el proyecto.** En una carpeta nueva, o en la vacía donde está el usuario:

   ```bash
   node "<skill>/scripts/crear-proyecto.mjs" "<carpeta>" --nombre "Casa de Ana" --fotos "<carpeta con croquis y fotos>"
   cd "<carpeta>" && npm install
   ```

   El script copia la plantilla, pone el id del proyecto en `package.json` y copia las fotos a `fotos/originales/`, sin tocar los originales.

3. **Prepara las fotos.**
   - Corre `npm run fotos -- fotos/originales`.
   - Convierte HEIC a JPG y reduce el tamaño, saca cuadros de los videos y arma hojas de contacto en `fotos/vistas/_hoja-*.jpg`.
   - Mira primero las hojas de contacto y abre fotos sueltas solo para los detalles. Leer cada original completo agota el contexto sin aportar más.

4. **Levanta el plano** siguiendo `references/levantar-plano.md`:
   1. Topología del croquis.
   2. Ejes de muros que cierren con las medidas reales.
   3. Contorno y ambientes.
   4. Vanos y empotrados.
   5. Acabados.

   Escribe `data/plano.json` con el formato de `references/formato-plano.md`. Los vanos pueden ir en coordenadas absolutas (`side`, `a`, `b`), que es lo más cómodo a mano.

5. **Valida.**
   - Corre `npm run validar` y corrige hasta que no haya errores.
   - Lee los avisos: un hueco entre ambientes o un ambiente sin puerta suele ser un error real.
   - Al terminar, `npm run validar -- --inicial` normaliza el archivo y guarda `data/plano-inicial.json`, al que vuelve el botón "Volver al plano inicial".

6. **Revisa visualmente.**
   - Corre `npm run check -- --ambientes`. Guarda capturas del plano, del 3D general, de planta, de fachada y de cada ambiente en `screenshots/`, y lista los errores de consola.
   - Mira las capturas y compáralas con el croquis y las fotos.
   - Corrige lo que no calce, hasta 3 rondas. Lo que siga dudoso va a la lista de supuestos.

7. **Levanta el servidor** (ver [Servidor](#servidor)) y comprueba que responda.

8. **Entrega.** En pocas líneas, en el idioma del usuario:
   - La dirección y cómo abrirlo otra vez (doble clic en `Iniciar servidor.cmd` o `.command`).
   - Qué puede hacer: lo básico de `references/editor.md`.
   - La lista corta de supuestos, empezando por los que más pesan, con qué medida conviene confirmar.
   - Ofrece guardar el proyecto en un repositorio **privado**, porque las fotos, el plano y la dirección son datos personales. No lo crees sin su confirmación.

## Flujo B: cambios a un plano existente

1. **Lee `data/plano.json`.**
   - Ese archivo es el plano real del usuario, con todo lo que editó. Las coordenadas que recuerdes de antes pueden haber cambiado.
   - Nunca lo regeneres desde cero.
2. **Decide cómo hacer el cambio:**
   - **Si es algo que el usuario puede hacer en la página,** como mover una pared, cambiar un ancho o agregar una puerta, puedes hacerlo tú o explicarle cómo, según lo que pida.
   - **Si la página puede estar abierta,** escribe el cambio como migración en `src/migrations.js`. Un cambio directo al JSON lo pisaría el siguiente autoguardado de la página. La migración se aplica sola al recargar, una vez, en el archivo y en el navegador.
     - Calcúlala sobre la geometría actual: busca ambientes, paredes y vanos. No uses coordenadas fijas.
     - Detalle y ejemplo en `references/cambios.md`.
   - **Si sabes que no hay ninguna página abierta,** puedes editar el JSON y correr `npm run validar`.
3. **Si el cambio toca código** (un tipo de vano nuevo, algo del 3D):
   - Trabaja en una copia del proyecto, pruébala y copia todos los archivos de una vez. Cada archivo guardado en `src/` recarga la página del usuario.
4. **Verifica:**
   - Corre `npm run validar` y `npm run check`, y mira las capturas.
   - Cuenta qué cambió y qué supuestos tomaste. Si un pedido admitía dos lecturas ("a la derecha" ¿desde dónde?), di cuál elegiste para que el usuario lo confirme.

## Servidor

- **Windows:** desde la carpeta del proyecto, `Start-Process -FilePath "Iniciar servidor.cmd" -WorkingDirectory "<carpeta>"`. Abre su propia ventana.
- **macOS:** `open "<carpeta>/Iniciar servidor.command"`.
- **Linux:** `./iniciar-servidor.sh` en una terminal aparte (o con `nohup … &`).

Puntos importantes:
- **Ventana propia.** Así el servidor sigue vivo aunque termine tu sesión. Un proceso en segundo plano lanzado desde aquí puede morir sin aviso, y entonces la página deja de guardar en el archivo.
- **Comprueba que responde:** `http://127.0.0.1:5173/__plan/info` devuelve `{ "project": "<id>" }`.
  - Si el puerto 5173 lo usa otro proyecto, Vite toma el siguiente (5174…). La ventana del servidor muestra la dirección real.
- **No reinicies ni apagues el servidor por tu cuenta.** Si hace falta, pídeselo al usuario: es su ventana y puede tener la página abierta.
  - La página aguanta un corte: avisa en rojo, guarda en el navegador y reintenta. Pero al volver el servidor, Vite la recarga.

## Criterios que importan

- **Medidas.**
  - Todo va en metros.
  - El croquis da la topología, las medidas reales mandan y lo demás se estima de las fotos.
  - Las medidas reales se marcan con `real` y en `notes`.
  - No presentes una estimación como dato.
- **Orientación.** La fachada va en y ≈ 0, con x de izquierda a derecha mirando desde la calle. No agregues sol, norte ni orientación geográfica salvo que el usuario lo pida.
- **Solo la casa.** No agregues muebles sueltos ni decoración que el usuario no pidió. Los empotrados (closets, muebles de cocina) sí van si se ven en las fotos.
- **El trabajo del usuario es sagrado.**
  - Antes de un cambio grande, deja un respaldo en `data/historial/` o en un commit.
  - `npm run check` nunca escribe el plano: intercepta los guardados.
- **Privacidad.** Las fotos, el plano y la dirección son personales.
  - Solo se suben a un repositorio privado, y únicamente si el usuario lo pide o lo confirma.
  - Nunca los incluyas en algo público.
- **Comunicación.**
  - Escribe en el idioma del usuario, con frases cortas y sin jerga técnica.
  - Muestra resultados (capturas, lo que verá en la página) antes que detalles internos.
