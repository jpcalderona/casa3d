// Cambios puntuales sobre un plano que el usuario ya está editando en el navegador.
//
// Por qué existen: la página guarda sola su copia del plano. Si se edita data/plano.json a mano mientras la página
// está abierta, el siguiente autoguardado lo pisa. Un cambio escrito aquí, en cambio, se aplica al cargar la página
// a las dos versiones (archivo y navegador) por igual, una sola vez, y queda anotado en plan.applied.
//
// Cada cambio se calcula sobre la geometría ACTUAL del plano (buscando ambientes, paredes y vanos), no con
// coordenadas fijas: así funciona aunque el usuario haya movido paredes.
//
// Para agregar uno: suma un objeto { id, apply } a PATCHES con un id nuevo (fecha + descripción corta).
// apply(m) recibe el plano (normalizado) y devuelve una copia cambiada, o null si no puede aplicarse.
// Nunca cambies el id de un cambio ya publicado (se volvería a aplicar).
import { OPENING_TYPES } from './house.js';
import * as M from './plan-model.js';

export const isDoor = (o) => !!OPENING_TYPES[o.type]?.door;

const PATCHES = [
  // Ejemplo (desactivado): ventana alta de 0.80 m junto a la ventana más ancha del dormitorio, en la misma pared.
  // {
  //   id: '2025-01-15-ventana-alta-dormitorio',
  //   apply(m) {
  //     const win = m.openings.filter((o) => o.room === 'dorm' && o.type === 'window').sort((a, b) => b.w - a.w)[0];
  //     if (!win) return null;
  //     const L = M.edgeAt(m.rooms.find((r) => r.id === 'dorm').poly, win.edge).L;
  //     const t = win.t + win.w + 0.4; // 40 cm después de la ventana, sobre el mismo borde
  //     if (t + 0.8 > L) return null;
  //     const next = M.clone(m);
  //     next.openings.push({ id: M.newId(next, 'op'), room: 'dorm', edge: win.edge, t: M.r3(t), w: 0.8, type: 'highwindow', sill: 1.8, head: 2.4 });
  //     return next;
  //   },
  // },
];

// Aplica los cambios pendientes; devuelve el plano y la lista de los que se aplicaron ahora
export function applyPatches(plan) {
  let m = plan;
  const done = [];
  for (const p of PATCHES) {
    if (m.applied?.includes(p.id)) continue;
    const next = p.apply(m);
    if (!next) { console.warn(`No se pudo aplicar "${p.id}" a este plano`); continue; }
    next.applied = [...(m.applied || []), p.id];
    m = next;
    done.push(p.id);
  }
  return { model: m, done };
}
