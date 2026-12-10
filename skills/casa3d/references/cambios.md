# Cambios a un proyecto existente y ampliaciones del código

Léelo cuando el usuario pida cambios sobre un plano que ya editó, o cuando haya que ampliar la app con un tipo de vano nuevo, una textura o algo del 3D.

## Contenido

1. [La regla de oro](#la-regla-de-oro)
2. [Cambiar el plano con la página abierta](#cambiar-el-plano-con-la-página-abierta)
3. [Escribir un cambio puntual (migración)](#escribir-un-cambio-puntual-migración)
4. [Interpretar descripciones del usuario](#interpretar-descripciones-del-usuario)
5. [Cambiar el código sin interrumpir al usuario](#cambiar-el-código-sin-interrumpir-al-usuario)
6. [Ampliar la app](#ampliar-la-app)
7. [Cómo está armado el 3D](#cómo-está-armado-el-3d)

## La regla de oro

**`data/plano.json` es del usuario.**
- Ahí están las horas que pasó arrastrando paredes. Léelo antes de tocar nada.
- Nunca lo regeneres desde cero ni lo pises con una versión tuya, salvo que el usuario lo pida explícitamente. Aun así, primero deja una copia en `data/historial/`.
- Si el proyecto usa git, conviene hacer un commit de respaldo antes de un cambio grande.

## Cambiar el plano con la página abierta

La página guarda sola su copia del plano, en el archivo y en el navegador. Si editas `data/plano.json` a mano mientras está abierta, pasan dos cosas:
- Vite no recarga la página, porque `data/` está excluido.
- El siguiente autoguardado del usuario **pisa tu cambio**.

Por eso:
- **Cambios a datos** (agregar una ventana, mover un closet, cambiar una altura): escríbelos como **cambio puntual** en `src/migrations.js`.
  1. Al guardar el archivo, Vite recarga la página.
  2. El cambio se aplica una sola vez a la versión del archivo y a la del navegador, y la página guarda el resultado.
  3. Funciona igual si la página está cerrada: se aplica la próxima vez que se abra.
- **Si sabes con certeza que no hay ninguna página abierta,** porque el usuario lo confirmó o el servidor está apagado, puedes editar el JSON directamente y luego correr `npm run validar`.
- **Para mirar el estado actual,** lee `data/plano.json`. Después de que la página aplicó un cambio, `"applied"` incluye su id.

## Escribir un cambio puntual (migración)

Agrega un objeto a `PATCHES` en `src/migrations.js`:

```js
{
  // Closet empotrado en el dormitorio, a 31.5 cm de la puerta, hacia la derecha mirando desde la puerta, hasta la esquina
  id: '2025-03-02-closet-dormitorio',            // fecha + descripción; nunca lo cambies después de publicarlo
  apply(m) {
    const room = m.rooms.find((r) => r.id === 'dorm');
    const door = m.openings.find((o) => o.room === 'dorm' && isDoor(o));
    if (!room || !door) return null;               // null = no se pudo aplicar (queda avisado en la consola)
    const e = M.edgeAt(room.poly, door.edge);
    // "derecha mirando hacia dentro del ambiente desde la puerta" = vector (nIn.y, -nIn.x)
    const right = [e.nIn[1], -e.nIn[0]];
    const towardEnd = M.dot(right, e.u) > 0;       // ¿la derecha va hacia el final del borde?
    const gap = 0.315;
    const t = towardEnd ? door.t + door.w + gap : 0;
    const w = towardEnd ? e.L - t : door.t - gap;
    if (w < 0.3) return null;
    const next = M.clone(m);
    next.fixtures.push({ id: M.newId(next, 'fx'), type: 'closet', room: 'dorm', edge: door.edge,
      t: M.r3(t), w: M.r3(w), depth: 0.57, z0: 0, z1: null });
    return next;
  },
},
```

Pautas:
- **Calcula todo sobre la geometría actual.** Busca ambientes por id, paredes con `findSideEdge` o `facingEdges`, y vanos por tipo. No uses coordenadas fijas: el usuario pudo haber movido paredes.
- **Devuelve una copia** (`M.clone`) y usa `M.newId` para los ids.
- **Revisa antes de publicar.** Prueba el cambio con un script de Node que importe `src/plan-model.js` y `src/migrations.js` y lo aplique a una copia de `data/plano.json`. Imprime las coordenadas resultantes y comprueba que el resultado sea el esperado.
- **Verifica después de publicar.** Comprueba que `applied` incluya el id y corre `npm run validar` y `npm run check`.

Funciones útiles de `src/plan-model.js` (importado como `M`):

- **Geometría:**
  - `edgeAt(poly, i)` → `{ a, b, u, nIn, L }`
  - `sideOf(nIn)` → `s` | `n` | `w` | `e` | `diag`
  - `findSideEdge(poly, side)`
  - `pointInPoly`, `centroid`, `bbox`, `polyArea`
- **Relaciones:**
  - `facingEdges(m, roomId, edge)`: qué hay al otro lado del muro, con tramos `lo`–`hi` y grosor `d`.
  - `wallDepth`, `acrossDepth(m, roomId, P, nIn)`: distancia a la pared de enfrente.
- **Vanos:**
  - `openingGeom(m, op)` → `{ P0, P1, u, nIn, m, d }`
  - `addOpening(m, roomId, edge, type)`, `updateOpening(m, id, patch)`, `deleteOpening`
  - `fromAbsolute(m, { room, side, a, b, … })`: convierte el formato absoluto al anclado.
- **Empotrados:**
  - `fixtureGeom`, `addFixture`, `updateFixture`, `deleteFixture`
- **Paredes y ambientes:**
  - `moveEdge(m, ref, i, delta, 'pared' | 'ambiente' | 'libre')`, `moveSide(m, roomId, side, delta, mode)`
  - `setWallThickness`, `setVertex`, `chamfer`, `addRoom`, `deleteRoom`, `translateRoom`
  - `setCeiling(m, h)`

## Interpretar descripciones del usuario

La gente describe posiciones desde donde está parada. Tradúcelas con vectores, no a ojo:

- **"A la derecha de la puerta, mirando desde la puerta hacia el ambiente":** derecha = `(nIn.y, -nIn.x)` del borde de la puerta.
- **"La pared que colinda con el baño":** es el borde del ambiente cuyo `facingEdges` incluye al baño.
- **"La misma pared de la ventana":** usa el mismo `edge` que ese vano.
- **"Al fondo" y "al frente":** el fondo es y mayor; el frente es y menor, hacia la calle.
- **"La parte de arriba hasta el techo es de vidrio":** en una puerta es `glassTop: true`. En un tramo sin puerta es un `glasspanel` con `head: null`.
- **"Un muro que baja del techo a la mitad":** un `dropwall` cruzando el ambiente.

Si una descripción admite dos lecturas que llevan a resultados distintos, elige la más probable según las fotos y dila en la respuesta para que el usuario la confirme. No bloquees el trabajo por eso: corregirlo después en el editor es fácil.

## Cambiar el código sin interrumpir al usuario

Cada archivo de `src/` que guardas hace que Vite recargue la página del usuario. Si cambias el código de a poco, la página se recarga muchas veces y puede quedar a medio camino con errores. Para evitarlo:

1. **Trabaja en una copia.** Copia el proyecto a una carpeta temporal (sin `node_modules`; enlázalo) y haz ahí todos los cambios.
2. **Prueba la copia.** Levanta un servidor propio en otro puerto, o usa `npm run check` en esa copia, que arranca su propio servidor si el de 5173 es de otro proyecto.
3. **Copia de una sola vez.** Cuando funcione, copia todos los archivos cambiados al proyecto juntos, para que haya una sola recarga.
4. **Revisa el resultado.** Corre `npm run check` en el proyecto y mira las capturas. Máximo 3 rondas de corrección.

No reinicies el servidor del usuario por tu cuenta. Si hace falta reiniciarlo, pídeselo: es su ventana.

**Traer el código de una versión nueva de la skill:**
- Ejecuta `node <skill>/scripts/crear-proyecto.mjs <proyecto> --actualizar`.
- Reemplaza solo el código y conserva `data/`, `fotos/` y `src/migrations.js`.
- Si el proyecto tenía cambios propios en `src/`, revísalos antes con `git diff` o compara los archivos, porque se pisarían.

## Ampliar la app

- **Tipo de vano nuevo:**
  1. Agrégalo a `OPENING_TYPES` en `src/house.js`, con `label`, `w`, `sill`, `head` y `door` o `window`.
  2. Dibújalo en 2D, en `openingSVG` de `src/plan2d.js`. Si es puerta o ventana, ya hereda el dibujo genérico.
  3. Dibújalo en 3D, en `buildOpening` de `src/view3d.js`.
- **Tipo de empotrado nuevo:**
  1. Agrégalo a `FIXTURE_TYPES`.
  2. Dibújalo en 2D, en `fixtureSVG`.
  3. Dibújalo en 3D, en `buildFixture`.
- **Textura nueva:** súmala en `makeTextures()` de `src/textures.js`, con `planks`, `tiles`, `solid` o `stone`. Después úsala en `floor` o `wallFinish`.
- **Propiedad nueva del plano** (por ejemplo, un color por ambiente):
  1. Léela en `view3d.js` o `plan2d.js` con un valor por defecto, para que los planos viejos sigan funcionando.
  2. Documéntala en `references/formato-plano.md` de la skill.
  3. Agrega su control en `npm run validar` (`scripts/validar.mjs`).
- **Muebles sueltos** (camas, sofás) todavía no existen. Si el usuario los pide, crea una lista nueva `furniture` en el plano, con posición y rotación libres dentro de un ambiente. No uses `fixtures`, que van anclados a una pared. Dibújalos en 2D y 3D, y edítalos con arrastre como los empotrados.

## Cómo está armado el 3D

Archivo: `src/view3d.js`.

- **Ejes:** la planta (x, y) pasa al mundo como (x, altura, −y).
- **Muros sin operaciones booleanas:**
  - Cada cara de muro es una grilla de rectángulos que deja libres los vanos. Hay una cara por borde de ambiente y otra por borde del contorno.
  - Las caras exteriores son fachada (con zócalo) en el lado de y mínima, y medianera en los demás lados.
  - Arriba va una tapa: el contorno menos los ambientes.
  - Cada vano lleva sus derrames: jambas, alféizar y dintel.
- **Mallas por material:** la geometría se acumula por material en `Acc`, y se arma una malla por material.
- **Grupos:**
  - Techos (`gCeil`): cielo raso, losa, policarbonato, florones.
  - Vanos: marcos, vidrios, hojas.
  - Empotrados.
  - Etiquetas (CSS2D).
- **Cámara:**
  - `setPreset('general' | 'planta' | 'fachada')`.
  - `flyToRoom(id)` pone la cámara a 1.55 m de altura en la esquina con más vista, y en los ambientes angostos mira hacia su puerta.
- **Reconstrucción:** el 3D se rehace entero con cada cambio del plano y tarda menos de 0.1 s. No hace falta actualizarlo por partes.
