import './style.css';
import { createPlan } from './plan2d.js';
import { DEFAULT_PLAN, OPENING_TYPES, FIXTURE_TYPES, ZONES, zoneColors } from './house.js';
import * as M from './plan-model.js';
import { applyPatches } from './migrations.js';

const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const fmt = (n) => n.toFixed(2);
// hasta el milímetro cuando hace falta (p. ej. 0.315 m), si no con 2 decimales
const fmtc = (n) => (Math.abs(n * 100 - Math.round(n * 100)) > 0.05 ? n.toFixed(3) : n.toFixed(2));
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

// __PROJECT_ID__ lo define vite.config.js con el "name" de package.json: cada proyecto guarda su copia del
// plano en el navegador con su propia clave (varios proyectos pueden usar el mismo puerto sin mezclarse).
const PROJECT_ID = typeof __PROJECT_ID__ === 'string' ? __PROJECT_ID__ : 'plano';
const STORAGE_KEY = `casa3d-${PROJECT_ID}`;

// Plano inicial (el que se armó con el croquis y las fotos): data/plano-inicial.json, o el de ejemplo
async function initialPlan() {
  try {
    const j = await (await fetch('/__plan/inicial', { cache: 'no-store' })).json();
    if (isPlan(j.plan)) return M.normalize(j.plan);
  } catch { /* sin servidor */ }
  return M.normalize(DEFAULT_PLAN);
}

// Nombre del proyecto en la barra superior y en la pestaña del navegador
function setTitle(m) {
  const name = m.name || 'Mi casa';
  const el = $('.brand strong');
  if (el && el.textContent !== name) el.textContent = name;
  document.title = `${name} · plano 2D y modelo 3D`;
}

// ═══════════════════════════════════════════════════════════════════════════
// Estado del editor
// ═══════════════════════════════════════════════════════════════════════════
const state = {
  model: M.normalize(DEFAULT_PLAN),
  sel: null, // { type: 'room'|'edge'|'vertex'|'opening'|'fixture', room, edge, vertex, opening, fixture }
  mode: localStorage.getItem(`${STORAGE_KEY}-modo`) || 'pared',
  past: [],
  future: [],
  anchorW: 'e', // qué lado se mueve al cambiar el ancho
  anchorD: 'n', // qué lado se mueve al cambiar el largo
  chamfer: 0.3,
  server: false,
  status: { cls: '', text: '' },
  dirty: false, // hay cambios que todavía no están en data/plano.json
  alt: null, // otra versión encontrada en el navegador al abrir (respaldada)
};

const MODES = {
  pared: ['Toda la pared', 'La pared se mueve entera, con sus dos caras: los ambientes de ambos lados se ajustan y el grosor se mantiene.'],
  ambiente: ['Solo este ambiente', 'Solo el tramo de pared que da a este ambiente; el de enfrente se ajusta en ese tramo (puede quedar un quiebre).'],
  libre: ['Solo el borde', 'Solo el borde de este ambiente: el muro se vuelve más grueso o más delgado.'],
};

const plan = createPlan($('#plan-stage'), {
  mode: () => state.mode,
  select: (sel) => { state.sel = sel; refresh(); },
  commit: (model, sel) => commit(model, sel),
});

function validSel(sel, m = state.model) {
  if (!sel) return null;
  if (sel.type === 'opening') return m.openings.some((o) => o.id === sel.opening) ? sel : null;
  if (sel.type === 'fixture') return (m.fixtures || []).some((f) => f.id === sel.fixture) ? sel : null;
  const r = m.rooms.find((x) => x.id === sel.room);
  if (!r) return null;
  if (sel.type === 'edge' && !(sel.edge >= 0 && sel.edge < r.poly.length)) return { type: 'room', room: sel.room };
  if (sel.type === 'vertex' && !(sel.vertex >= 0 && sel.vertex < r.poly.length)) return { type: 'room', room: sel.room };
  return sel;
}

function commit(model, sel = state.sel) {
  state.past.push(state.model);
  if (state.past.length > 150) state.past.shift();
  state.future = [];
  state.model = model;
  state.sel = validSel(sel, model);
  refresh();
  scheduleSave();
}
function undo() {
  if (!state.past.length) return;
  state.future.push(state.model);
  state.model = state.past.pop();
  state.sel = validSel(state.sel);
  refresh();
  scheduleSave();
}
function redo() {
  if (!state.future.length) return;
  state.past.push(state.model);
  state.model = state.future.pop();
  state.sel = validSel(state.sel);
  refresh();
  scheduleSave();
}

function refresh() {
  setTitle(state.model);
  plan.render(state.model, state.sel);
  renderPanel();
  schedule3D();
}

// ═══════════════════════════════════════════════════════════════════════════
// Guardado
// - Cada cambio se guarda solo en data/plano.json (servidor de Vite) y en este navegador.
// - Si el servidor está apagado, reintenta hasta lograrlo y lo avisa en rojo arriba.
// - Botón "Guardar" / Ctrl+S: guarda ya y deja una copia fechada en data/historial/
//   (sin servidor, descarga el plano como archivo).
// - Al abrir, si el navegador y el archivo difieren, usa el más nuevo y respalda el otro.
// ═══════════════════════════════════════════════════════════════════════════
const save = { timer: null, retryTimer: null, retryMs: 3000, inFlight: null };
const clock = (d) => d.toLocaleTimeString('es', { hour: '2-digit', minute: '2-digit', second: '2-digit' });

function setStatus(cls, text) {
  state.status = { cls, text };
  const el = $('#save-status');
  if (el) { el.className = `save ${cls}`; el.textContent = text; }
  $('#btn-save')?.classList.toggle('pending', state.dirty);
}

const payload = () => JSON.stringify({ ...state.model, savedAt: new Date().toISOString() });
function writeLocal(text) {
  try { localStorage.setItem(STORAGE_KEY, text); } catch { /* sin espacio */ }
}

function scheduleSave() {
  state.dirty = true;
  writeLocal(payload());
  clearTimeout(save.timer);
  setStatus('busy', 'Cambios sin guardar…');
  save.timer = setTimeout(() => saveNow(), 500);
}

async function saveNow({ manual = false } = {}) {
  clearTimeout(save.timer);
  clearTimeout(save.retryTimer);
  if (save.inFlight) await save.inFlight.catch(() => {});
  const model = state.model;
  const body = payload();
  writeLocal(body);
  setStatus('busy', 'Guardando…');
  const req = fetch('/__plan', {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...(manual ? { 'x-snapshot': '1' } : {}) },
    body,
    signal: AbortSignal.timeout(8000),
  }).then(async (r) => {
    const j = await r.json().catch(() => ({}));
    if (!r.ok || !j.ok) throw new Error(j.error || `HTTP ${r.status}`);
  });
  save.inFlight = req;
  try {
    await req;
    state.server = true;
    save.retryMs = 3000;
    if (state.model === model) state.dirty = false;
    if (state.dirty) {
      setStatus('busy', 'Cambios sin guardar…');
      save.timer = setTimeout(() => saveNow(), 300);
    } else {
      setStatus('ok', `✓ Guardado${manual ? ' (con copia en historial)' : ''} · ${clock(new Date())}`);
    }
    return true;
  } catch {
    if (manual) exportJSON();
    setStatus('err', manual
      ? `⚠ Servidor apagado: se descargó ${PROJECT_ID}.json · reintentando`
      : '⚠ SIN GUARDAR en el archivo (servidor apagado) · reintentando');
    save.retryTimer = setTimeout(() => saveNow(), save.retryMs);
    save.retryMs = Math.min(save.retryMs * 2, 30000);
    return false;
  } finally {
    if (save.inFlight === req) save.inFlight = null;
  }
}

// Al cerrar o recargar con cambios sin guardar en el archivo: aviso del navegador
window.addEventListener('beforeunload', (e) => {
  if (!state.dirty) return;
  writeLocal(payload());
  e.preventDefault();
  e.returnValue = '';
});

function isPlan(o) {
  return o && Array.isArray(o.footprint) && o.footprint.length >= 3 && Array.isArray(o.rooms);
}
// Forma comparable de un plano (sin fecha de guardado)
function canon(p) {
  const m = M.normalize(p);
  delete m.savedAt;
  delete m.version;
  return JSON.stringify(m);
}

async function loadInitial() {
  let file = null;
  let mtime = 0;
  try {
    const r = await fetch('/__plan', { cache: 'no-store' });
    const j = await r.json();
    state.server = true;
    if (isPlan(j.plan)) { file = j.plan; mtime = j.mtime || 0; }
  } catch { /* sin servidor de Vite */ }
  let local = null;
  try {
    const s = JSON.parse(localStorage.getItem(STORAGE_KEY));
    if (isPlan(s)) local = s;
  } catch { /* nada guardado en el navegador */ }
  const when = (p, fallback = 0) => Date.parse(p?.savedAt ?? '') || fallback;
  // Cambios puntuales pendientes (migrations.js): se aplican a las dos versiones por igual
  const patched = (p) => (p ? applyPatches(M.normalize(p)) : null);
  const F = patched(file);
  const L = patched(local);

  if (F && L && canon(F.model) !== canon(L.model)) {
    // Nada se pierde: la versión del navegador queda respaldada en data/historial antes de decidir
    let where = 'data/historial/';
    try {
      const r = await fetch('/__plan/respaldo', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(local) });
      where = (await r.json()).file || where;
    } catch { /* se intentó */ }
    if (when(local) > when(file, mtime)) {
      return { model: L.model, cls: 'busy', text: 'Se recuperaron cambios de este navegador más nuevos que el archivo…', saveNow: true };
    }
    state.alt = { model: L.model, where };
    return { model: F.model, cls: 'ok', text: '✓ Plano cargado de data/plano.json', saveNow: F.done.length > 0 };
  }
  if (F) {
    return F.done.length
      ? { model: F.model, cls: 'busy', text: 'Se agregaron los elementos nuevos al plano…', saveNow: true }
      : { model: F.model, cls: 'ok', text: '✓ Plano cargado de data/plano.json' };
  }
  if (L) {
    return state.server
      ? { model: L.model, cls: 'busy', text: 'Plano recuperado de este navegador…', saveNow: true }
      : { model: L.model, cls: 'err', text: '⚠ Servidor apagado: el plano está solo en este navegador', saveNow: true };
  }
  return { model: await initialPlan(), cls: '', text: 'Plano inicial · los cambios se guardan solos', saveNow: state.server };
}

// ═══════════════════════════════════════════════════════════════════════════
// Panel
// ═══════════════════════════════════════════════════════════════════════════
const SIDES = [['n', 'Fondo'], ['s', 'Frente'], ['w', 'Izquierda'], ['e', 'Derecha']];
const zoneName = Object.fromEntries(Object.entries(ZONES).filter(([k]) => k !== 'ajeno'));

function swatch(r) {
  return r.zone === 'exterior' ? 'class="hatch"' : r.zone === 'ajeno' ? 'class="hatch-ajeno"' : `style="background:${zoneColors[r.zone] || '#eee'}"`;
}

// Nombre del extremo de un borde según hacia dónde corre
function endNames(u) {
  if (Math.abs(u[0]) >= Math.abs(u[1])) return u[0] > 0 ? ['el lado izquierdo', 'el lado derecho'] : ['el lado derecho', 'el lado izquierdo'];
  return u[1] > 0 ? ['el frente', 'el fondo'] : ['el fondo', 'el frente'];
}

const END_SHORT = { 'el lado izquierdo': 'izq.', 'el lado derecho': 'der.', 'el frente': 'frente', 'el fondo': 'fondo' };

function wallThickness(m, roomId, j) {
  const f = M.facingEdges(m, roomId, j);
  if (!f.length) return null;
  // un ambiente pegado sin muro (p. ej. la entrada frente a la sala) no cuenta si hay muro en otro tramo
  const walls = f.filter((x) => x.d > 0.01);
  const ds = (walls.length ? walls : f).map((x) => Math.max(0, x.d));
  return [Math.min(...ds), Math.max(...ds)];
}

function opsOfRoom(m, roomId) {
  const r = m.rooms.find((x) => x.id === roomId);
  return m.openings.filter((op) => {
    if (op.room === roomId) return true;
    const g = M.openingGeom(m, op);
    if (!g) return false;
    const far = M.add(M.add(g.P0, M.mul(g.u, op.w / 2)), M.mul(g.m, g.d));
    return r.poly.some((_, j) => {
      const e = M.edgeAt(r.poly, j);
      const s = M.dot(M.sub(far, e.a), e.u);
      return s >= -0.01 && s <= e.L + 0.01 && Math.abs(M.dot(M.sub(far, e.a), e.nIn)) < 0.01;
    });
  });
}

const nudgeBtns = (attrs) => [-10, -1, 1, 10].map((c) => `<button ${attrs} data-cm="${c}">${c > 0 ? '+' : '−'}${Math.abs(c)}</button>`).join('');
const num = (key, val, { step = 0.01, min = 0, unit = 'm', disabled = false } = {}) =>
  `<span class="num"><input type="number" data-in="${key}" value="${val}" step="${step}" min="${min}" ${disabled ? 'disabled' : ''}/><span>${unit}</span></span>`;

function roomHTML(m, s) {
  const r = m.rooms.find((x) => x.id === s.room);
  const d = M.roomDims(r.poly);
  const area = M.polyArea(r.poly);
  const ops = opsOfRoom(m, r.id);
  const fxs = (m.fixtures || []).filter((f) => f.room === r.id);
  let html = `
    <div class="sel-box">
      <div class="sel-title"><i ${swatch(r)}></i><input data-in="name" value="${esc(r.name)}" aria-label="Nombre del ambiente"/></div>
      <div class="sel-stats"><b>${area.toFixed(2)} m²</b> · ${fmt(d.w)} × ${fmt(d.d)} m${d.isRect ? '' : ' (medidas máximas)'} · perímetro ${M.perimeter(r.poly).toFixed(2)} m</div>
      <div class="grid2">
        <label>Zona</label>
        <select data-in="zone">${Object.entries(ZONES).map(([k, v]) => `<option value="${k}" ${r.zone === k ? 'selected' : ''}>${v}</option>`).join('')}</select>
        <label>Ancho</label>
        <div class="row">${num('w', fmt(d.w), { min: 0.2 })}
          <span class="anchor" title="Qué lado se mueve">mueve <button data-anchor-w="w" class="${state.anchorW === 'w' ? 'on' : ''}">izq.</button><button data-anchor-w="e" class="${state.anchorW === 'e' ? 'on' : ''}">der.</button></span></div>
        <label>Largo</label>
        <div class="row">${num('d', fmt(d.d), { min: 0.2 })}
          <span class="anchor" title="Qué lado se mueve">mueve <button data-anchor-d="s" class="${state.anchorD === 's' ? 'on' : ''}">frente</button><button data-anchor-d="n" class="${state.anchorD === 'n' ? 'on' : ''}">fondo</button></span></div>
      </div>
      <h4>Mover lados <small>cm · + agranda el ambiente</small></h4>
      <div class="nudges">
        ${SIDES.filter(([sd]) => M.findSideEdge(r.poly, sd) >= 0).map(([sd, l]) => `<span>${l}</span>${nudgeBtns(`data-nudge="${sd}"`)}`).join('')}
      </div>`;

  if (s.type === 'edge') {
    const e = M.edgeAt(r.poly, s.edge);
    const side = M.sideOf(e.nIn);
    const th = wallThickness(m, r.id, s.edge);
    const thTxt = th && th[1] - th[0] > 0.005 ? ` <small>(${fmt(th[0])} a ${fmt(th[1])})</small>` : '';
    html += `
      <div class="sub">
        <div class="sub-title">Pared ${s.edge + 1} · ${M.SIDE_NAMES[side]} · ${fmt(e.L)} m de largo</div>
        <div class="grid2">
          <label>Mover</label><div class="nudges one">${nudgeBtns('data-edge-nudge')}</div>
          <label>Grosor</label><div class="row">${th ? num('thick', fmt(th[0])) : '<span class="muted">sin muro enfrente</span>'}${thTxt}</div>
        </div>
        <div class="add-ops"><span>Agregar en esta pared:</span>
          ${Object.entries(OPENING_TYPES).map(([t, v]) => `<button data-add-op="${t}">${v.label}</button>`).join('')}
        </div>
        <div class="add-ops"><span>Empotrado:</span>
          ${Object.entries(FIXTURE_TYPES).map(([t, v]) => `<button data-add-fx="${t}">${v.label}</button>`).join('')}
        </div>
        <p class="hint">Flechas del teclado: mueven esta pared 1 cm (con Shift, 10 cm).</p>
      </div>`;
  }
  if (s.type === 'vertex') {
    const p = r.poly[s.vertex];
    html += `
      <div class="sub">
        <div class="sub-title">Esquina ${s.vertex + 1}</div>
        <div class="grid2">
          <label>X</label>${num('vx', fmt(p[0]), { min: -99 })}
          <label>Y</label>${num('vy', fmt(p[1]), { min: -99 })}
        </div>
        <div class="row gap">
          <button data-act="chamfer" class="btn">◢ Hacer diagonal</button> de ${num('chamfer', fmt(state.chamfer), { min: 0.05 })}
        </div>
        <div class="row gap"><button data-act="del-vertex" class="btn" ${r.poly.length <= 3 ? 'disabled' : ''}>Quitar esquina</button></div>
        <p class="hint">X: desde el lado izquierdo de la casa · Y: desde la fachada. Arrastra la esquina en el plano (Alt: sin imán).</p>
      </div>`;
  }

  html += `
      <h4>Paredes del ambiente <small>clic para elegir</small></h4>
      <div class="chips">
        ${r.poly.map((_, j) => {
          const e = M.edgeAt(r.poly, j);
          const th = wallThickness(m, r.id, j);
          const on = s.type === 'edge' && s.edge === j ? 'on' : '';
          return `<button class="chip ${on}" data-sel-edge="${j}" title="${M.SIDE_NAMES[M.sideOf(e.nIn)]}">${j + 1}. ${fmt(e.L)} m${th ? ` · muro ${fmt(th[0])}` : ''}</button>`;
        }).join('')}
      </div>
      <h4>Puertas, ventanas y vanos</h4>
      <div class="chips">
        ${ops.length ? ops.map((o) => `<button class="chip" data-sel-op="${esc(o.id)}">${OPENING_TYPES[o.type]?.label ?? o.type} · ${fmt(o.w)} m</button>`).join('') : '<span class="muted">Ninguno.</span>'}
      </div>
      <h4>Empotrados <small>closets, muebles fijos</small></h4>
      <div class="chips">
        ${fxs.length ? fxs.map((f) => `<button class="chip" data-sel-fx="${esc(f.id)}">${FIXTURE_TYPES[f.type]?.label ?? f.type} · ${fmt(f.w)} m</button>`).join('') : '<span class="muted">Ninguno.</span>'}
      </div>
      ${s.type === 'edge' ? '' : '<p class="hint add-hint">Para <b>agregar</b> una puerta, ventana, closet u otro elemento: elige primero la pared (clic en ella en el plano o en la lista de paredes).</p>'}
      <h4>Mover el ambiente entero <small>10 cm · solo este ambiente</small></h4>
      <div class="row gap">
        <button class="btn sq" data-move="-1,0" title="Izquierda">←</button><button class="btn sq" data-move="0,1" title="Hacia el fondo">↑</button>
        <button class="btn sq" data-move="0,-1" title="Hacia el frente">↓</button><button class="btn sq" data-move="1,0" title="Derecha">→</button>
        <button class="btn danger push" data-act="del-room">Eliminar ambiente</button>
      </div>
    </div>`;
  return html;
}

function openingHTML(m, s) {
  const op = m.openings.find((o) => o.id === s.opening);
  const g = M.openingGeom(m, op);
  const def = OPENING_TYPES[op.type];
  const room = m.rooms.find((r) => r.id === op.room);
  const [from, to] = endNames(g.u);
  const rest = g.e.L - op.t - op.w;
  const toCeil = op.head === null || op.head === undefined;
  const two = Array.isArray(op.leaves);
  const doorHTML = !def.door ? '' : `
      <div class="grid2 mt">
        <label>Hojas</label>
        <span class="anchor left"><button data-leaves="1" class="${two ? '' : 'on'}">1 hoja</button><button data-leaves="2" class="${two ? 'on' : ''}">2 hojas</button></span>
        ${two ? `<label>Hoja ${END_SHORT[from]}</label><div class="row">${num('op-leaf', fmt(op.leaves[0]), { min: 0.05 })}<span class="muted0">+ hoja ${END_SHORT[to]} ${fmt(op.leaves[1])} m</span></div>` : ''}
      </div>
      <label class="check"><input type="checkbox" data-in="op-glasstop" ${op.glassTop ? 'checked' : ''}/> Vidrio encima de la puerta hasta el techo (sin muro)</label>
      <div class="row gap">${two ? '<button class="btn" data-act="swap-leaves">⇆ Intercambiar hojas</button>' : '<button class="btn" data-act="flip-hinge">⇆ Bisagra al otro lado</button>'}<button class="btn" data-act="flip-swing">⇅ Abre hacia el otro lado</button></div>`;
  return `
    <div class="sel-box">
      <div class="sel-title"><b>${def.label}</b> <small>· ${esc(room.name)}, pared ${M.SIDE_NAMES[M.sideOf(g.nIn)]}</small></div>
      <div class="grid2">
        <label>Tipo</label>
        <select data-in="op-type">${Object.entries(OPENING_TYPES).map(([k, v]) => `<option value="${k}" ${op.type === k ? 'selected' : ''}>${v.label}</option>`).join('')}</select>
        <label>Ancho</label>${num('op-w', fmt(op.w), { min: 0.1 })}
        <label>Desde ${from}</label>${num('op-t', fmt(op.t))}
        <label>Hasta ${to}</label>${num('op-r', fmt(rest))}
        ${def.door || op.type === 'opening' ? '' : `<label>Alféizar</label>${num('op-sill', fmt(op.sill))}`}
        <label>${op.type === 'opening' || def.door ? 'Alto' : 'Dintel'}</label>
        <div class="row">${num('op-head', fmt(toCeil ? M.ceilingOf(m) : op.head), { disabled: toCeil })}
          ${def.window ? `<label class="check inline"><input type="checkbox" data-in="op-ceil" ${toCeil ? 'checked' : ''}/> hasta el techo</label>` : ''}</div>
        ${op.type === 'niche' ? `<label>Profundidad</label>${num('op-depth', fmt(op.depth ?? 0.12))}` : ''}
      </div>
      ${doorHTML}
      <div class="row gap">
        <button class="btn" data-act="back-room">← ${esc(room.name)}</button>
        <button class="btn danger push" data-act="del-op">Eliminar</button>
      </div>
      <p class="hint">Arrastra el vano en el plano para deslizarlo por la pared · Supr lo elimina.</p>
    </div>`;
}

// Separación entre un empotrado y los vanos de su misma pared (p. ej. "a 0.32 m de la puerta")
function gapsToOpenings(m, fx) {
  const out = [];
  for (const op of m.openings) {
    if (op.room !== fx.room || op.edge !== fx.edge) continue;
    const label = (OPENING_TYPES[op.type]?.label ?? op.type).toLowerCase();
    if (op.t + op.w <= fx.t + 0.001) out.push({ op, label, gap: fx.t - op.t - op.w, before: true });
    else if (op.t >= fx.t + fx.w - 0.001) out.push({ op, label, gap: op.t - fx.t - fx.w, before: false });
  }
  return out.sort((a, b) => a.gap - b.gap).slice(0, 2);
}

function fixtureHTML(m, s) {
  const fx = m.fixtures.find((f) => f.id === s.fixture);
  const g = M.fixtureGeom(m, fx);
  const def = FIXTURE_TYPES[fx.type] || { label: fx.type };
  const room = m.rooms.find((r) => r.id === fx.room);
  const [from, to] = endNames(g.u);
  const rest = g.e.L - fx.t - fx.w;
  const toCeil = fx.z1 === null;
  const gaps = gapsToOpenings(m, fx);
  return `
    <div class="sel-box">
      <div class="sel-title"><b>${def.label}</b> <small>· ${esc(room.name)}, pared ${M.SIDE_NAMES[M.sideOf(g.nIn)]}</small></div>
      <div class="grid2">
        <label>Tipo</label>
        <select data-in="fx-type">${Object.entries(FIXTURE_TYPES).map(([k, v]) => `<option value="${k}" ${fx.type === k ? 'selected' : ''}>${v.label}</option>`).join('')}</select>
        <label>${def.wLabel || 'Largo'}</label>${num('fx-w', fmtc(fx.w), { min: 0.1 })}
        <label>${def.dLabel || 'Fondo'}</label>${num('fx-depth', fmtc(fx.depth), { min: 0.05 })}
        <label>Desde ${from}</label>${num('fx-t', fmtc(fx.t))}
        <label>Hasta ${to}</label>${num('fx-r', fmtc(rest))}
        ${gaps.map((x) => `<label>A la ${esc(x.label)}</label><div class="row">${num(`fx-gap-${x.before ? 'b' : 'a'}-${x.op.id}`, fmtc(x.gap))}</div>`).join('')}
        <label>${fx.type === 'dropwall' ? 'Borde inferior' : 'Desde el piso'}</label>${num('fx-z0', fmtc(fx.z0 || 0))}
        <label>Hasta</label>
        <div class="row">${num('fx-z1', fmtc(toCeil ? M.ceilingOf(m) : fx.z1), { disabled: toCeil })}
          <label class="check inline"><input type="checkbox" data-in="fx-ceil" ${toCeil ? 'checked' : ''}/> el techo</label></div>
      </div>
      <div class="row gap">
        <button class="btn" data-act="back-room">← ${esc(room.name)}</button>
        <button class="btn danger push" data-act="del-fx">Eliminar</button>
      </div>
      <p class="hint">Arrastra el elemento en el plano para deslizarlo por la pared · Supr lo elimina. Sus divisiones interiores se detallarán más adelante.</p>
    </div>`;
}

function renderPanel() {
  const m = state.model;
  const s = state.sel;
  const listed = m.rooms.filter((r) => r.zone !== 'ajeno');
  const panel = $('#plan-panel');
  const scroll = panel.scrollTop;
  panel.innerHTML = `
    <div class="panel-head">
      <h2>Plano 2D <span class="tag">editable</span></h2>
      <div class="toolbar">
        <button data-act="undo" ${state.past.length ? '' : 'disabled'} title="Deshacer (Ctrl+Z)">↶</button>
        <button data-act="redo" ${state.future.length ? '' : 'disabled'} title="Rehacer (Ctrl+Y)">↷</button>
        <button data-act="add-room" title="Agregar un ambiente nuevo en el centro de la vista">＋ Ambiente</button>
      </div>
    </div>
    ${state.alt ? `<div class="recover"><b>Este navegador tenía otra versión del plano.</b>
      Quedó respaldada en <code>${esc(state.alt.where)}</code>; se abrió la del archivo.
      <div class="row gap"><button class="btn" data-act="use-alt">Usar la del navegador</button><button class="btn" data-act="dismiss-alt">Seguir con la del archivo</button></div></div>` : ''}

    <div class="modes">
      <span class="lbl">Al mover una pared</span>
      <div class="seg">${Object.entries(MODES).map(([k, [l]]) => `<button data-mode="${k}" class="${state.mode === k ? 'on' : ''}">${l}</button>`).join('')}</div>
      <p class="hint">${MODES[state.mode][1]}</p>
    </div>

    ${!s ? `<div class="sel-empty"><b>Haz clic en un ambiente</b> para seleccionarlo y cambiar sus medidas, o <b>arrastra una pared</b> directamente.<br/>
      <small>Con el ambiente seleccionado: arrastra sus bordes (barras) o esquinas (cuadrados).</small></div>`
      : s.type === 'opening' ? openingHTML(m, s) : s.type === 'fixture' ? fixtureHTML(m, s) : roomHTML(m, s)}

    <h3>Ambientes</h3>
    <table class="rooms-table">
      <thead><tr><th>Ambiente</th><th>Medidas</th><th>m²</th></tr></thead>
      <tbody>
        ${listed.map((r) => {
          const d = M.roomDims(r.poly);
          return `<tr data-room="${esc(r.id)}" class="${s?.room === r.id ? 'on' : ''}">
            <td><i ${swatch(r)}></i>${esc(r.name)}</td>
            <td>${fmt(d.w)} × ${fmt(d.d)}${d.isRect ? '' : '*'}</td>
            <td>${M.polyArea(r.poly).toFixed(1)}</td></tr>`;
        }).join('')}
      </tbody>
      <tfoot>
        <tr><td>Área útil (suma)</td><td></td><td>${M.usefulArea(m).toFixed(1)}</td></tr>
        <tr><td>Área total con muros</td><td></td><td>${M.builtArea(m).toFixed(1)}</td></tr>
      </tfoot>
    </table>
    <p class="foot-note">* forma irregular: medidas máximas. Área total = contorno de la casa menos lo que no es de la casa (achurado gris).</p>

    <div class="legend">
      ${Object.entries(zoneName).map(([k, v]) => `<span><i ${k === 'exterior' ? 'class="hatch"' : `style="background:${zoneColors[k]}"`}></i>${v}</span>`).join('')}
      ${m.rooms.some((r) => r.zone === 'ajeno') ? '<span><i class="hatch-ajeno"></i>No es de la casa</span>' : ''}
    </div>
    <div class="legend symbols">
      <span><svg viewBox="0 0 30 12"><rect x="0" y="2" width="30" height="8" fill="#2b2622"/></svg>Muro</span>
      <span><svg viewBox="0 0 30 12"><rect x="0" y="2" width="30" height="8" fill="#fff" stroke="#2b2622"/><line x1="0" y1="5" x2="30" y2="5" stroke="#4f86a8"/><line x1="0" y1="7" x2="30" y2="7" stroke="#4f86a8"/></svg>Ventana</span>
      <span><svg viewBox="0 0 30 12"><line x1="2" y1="11" x2="2" y2="1" stroke="#2b2622" stroke-width="1.5"/><path d="M2 1 A10 10 0 0 1 12 11" fill="none" stroke="#8b7f74" stroke-dasharray="2 2"/></svg>Puerta</span>
      <span><svg viewBox="0 0 30 12"><line x1="0" y1="3" x2="30" y2="3" stroke="#8b7f74" stroke-dasharray="3 2"/><line x1="0" y1="9" x2="30" y2="9" stroke="#8b7f74" stroke-dasharray="3 2"/></svg>Vano o ventana alta</span>
      <span><svg viewBox="0 0 30 12"><rect x="1" y="1" width="28" height="10" fill="#f6f1e9" stroke="#5f554d"/><line x1="1" y1="1" x2="29" y2="11" stroke="#b3a89c"/><line x1="29" y1="1" x2="1" y2="11" stroke="#b3a89c"/></svg>Closet empotrado</span>
      <span><svg viewBox="0 0 30 12"><rect x="1" y="3" width="28" height="6" fill="none" stroke="#5f554d" stroke-dasharray="3 2"/></svg>Muro colgante o mueble alto</span>
    </div>

    <h3>Archivo</h3>
    <div class="row gap wrap">
      <button class="btn" data-act="export">Exportar JSON</button>
      <button class="btn" data-act="import">Importar JSON</button>
      <button class="btn danger" data-act="reset">Volver al plano inicial</button>
    </div>
    <div class="note">
      <b>Guardado:</b> cada cambio se guarda solo en <code>data/plano.json</code>. El botón <b>Guardar</b> (Ctrl+S) guarda al instante
      y deja una copia fechada en <code>data/historial/</code>, que además guarda copias automáticas cada pocos minutos.<br/>
      ${m.notes ? `<b>Notas:</b> ${esc(m.notes)}<br/>` : ''}
      <b>Atajos:</b> Ctrl+S guardar · Ctrl+Z / Ctrl+Y · Esc deselecciona · Alt al arrastrar desactiva el imán.
    </div>`;
  panel.scrollTop = scroll;
}

// ── Acciones del panel (delegación de eventos)
const panel = $('#plan-panel');
const curRoom = () => state.model.rooms.find((r) => r.id === state.sel?.room);

panel.addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (!b || b.disabled) return;
  const m = state.model;
  const s = state.sel;
  const ds = b.dataset;
  if (ds.mode) {
    state.mode = ds.mode;
    localStorage.setItem(`${STORAGE_KEY}-modo`, ds.mode);
    renderPanel();
    return;
  }
  if (ds.anchorW) { state.anchorW = ds.anchorW; renderPanel(); return; }
  if (ds.anchorD) { state.anchorD = ds.anchorD; renderPanel(); return; }
  if (ds.nudge) {
    commit(M.moveSide(m, s.room, ds.nudge, +ds.cm / 100, state.mode));
    return;
  }
  if (ds.edgeNudge !== undefined) {
    const prev = M.edgeAt(M.polyOf(m, s.room), s.edge);
    const next = M.moveEdge(m, s.room, s.edge, +ds.cm / 100, state.mode);
    commit(next, reselectEdge(next, s.room, prev, +ds.cm / 100));
    return;
  }
  if (ds.selEdge !== undefined) { state.sel = { type: 'edge', room: s.room, edge: +ds.selEdge }; refresh(); return; }
  if (ds.selOp) { const o = m.openings.find((x) => x.id === ds.selOp); state.sel = { type: 'opening', opening: o.id, room: o.room }; refresh(); return; }
  if (ds.addOp) {
    const { model, id } = M.addOpening(m, s.room, s.edge, ds.addOp);
    commit(model, { type: 'opening', opening: id, room: s.room });
    return;
  }
  if (ds.addFx) {
    const { model, id } = M.addFixture(m, s.room, s.edge, ds.addFx);
    commit(model, { type: 'fixture', fixture: id, room: s.room });
    return;
  }
  if (ds.selFx) { state.sel = { type: 'fixture', fixture: ds.selFx, room: s.room }; refresh(); return; }
  if (ds.leaves) {
    const o = m.openings.find((x) => x.id === s.opening);
    const two = ds.leaves === '2';
    if (two === Array.isArray(o.leaves)) return;
    const a = M.r3(Math.max(0.05, o.w * 0.6));
    commit(M.updateOpening(m, o.id, { leaves: two ? [a, o.w - a] : null }));
    return;
  }
  if (ds.move) {
    const [dx, dy] = ds.move.split(',').map(Number);
    commit(M.translateRoom(m, s.room, dx * 0.1, dy * 0.1));
    return;
  }
  switch (ds.act) {
    case 'undo': undo(); break;
    case 'redo': redo(); break;
    case 'add-room': {
      const { model, id } = M.addRoom(m, plan.center());
      commit(model, { type: 'room', room: id });
      break;
    }
    case 'del-room':
      if (confirm(`¿Eliminar "${curRoom().name}"? Se puede deshacer con Ctrl+Z.`)) commit(M.deleteRoom(m, s.room), null);
      break;
    case 'chamfer': {
      commit(M.chamfer(m, s.room, s.vertex, state.chamfer), { type: 'room', room: s.room });
      break;
    }
    case 'del-vertex': commit(M.deleteVertex(m, s.room, s.vertex), { type: 'room', room: s.room }); break;
    case 'flip-hinge': {
      const o = m.openings.find((x) => x.id === s.opening);
      commit(M.updateOpening(m, o.id, { hinge: o.hinge === 'end' ? 'start' : 'end' }));
      break;
    }
    case 'flip-swing': {
      const o = m.openings.find((x) => x.id === s.opening);
      commit(M.updateOpening(m, o.id, { swing: o.swing === 'out' ? 'in' : 'out' }));
      break;
    }
    case 'swap-leaves': {
      const o = m.openings.find((x) => x.id === s.opening);
      commit(M.updateOpening(m, o.id, { leaves: [o.leaves[1], o.leaves[0]] }));
      break;
    }
    case 'del-op': commit(M.deleteOpening(m, s.opening), { type: 'room', room: s.room }); break;
    case 'del-fx': commit(M.deleteFixture(m, s.fixture), { type: 'room', room: s.room }); break;
    case 'back-room': state.sel = { type: 'room', room: s.room }; refresh(); break;
    case 'export': exportJSON(); break;
    case 'use-alt':
      commit(state.alt.model, null);
      state.alt = null;
      plan.render(state.model, state.sel, { refit: true });
      renderPanel();
      break;
    case 'dismiss-alt': state.alt = null; renderPanel(); break;
    case 'import': $('#import-file').click(); break;
    case 'reset':
      if (confirm('¿Volver al plano inicial (el armado con el croquis y las fotos)? Se puede deshacer con Ctrl+Z.')) {
        initialPlan().then((m0) => {
          commit(m0, null);
          plan.render(state.model, state.sel, { refit: true });
        });
      }
      break;
    default: break;
  }
});

panel.addEventListener('change', (e) => {
  const t = e.target;
  const key = t.dataset.in;
  if (!key) return;
  const m = state.model;
  const s = state.sel;
  const v = parseFloat(t.value);
  const room = curRoom();
  if (key === 'name') {
    const next = M.clone(m);
    const r = next.rooms.find((x) => x.id === s.room);
    r.name = t.value.trim() || r.name;
    delete r.lines;
    commit(next);
    return;
  }
  if (key === 'zone') {
    const next = M.clone(m);
    next.rooms.find((x) => x.id === s.room).zone = t.value;
    commit(next);
    return;
  }
  if (key === 'chamfer') { if (v > 0) state.chamfer = v; return; }
  if (key === 'op-type') {
    const def = OPENING_TYPES[t.value];
    commit(M.updateOpening(m, s.opening, { type: t.value, sill: def.sill, head: def.head }));
    return;
  }
  if (key === 'op-ceil') {
    const def = OPENING_TYPES[m.openings.find((o) => o.id === s.opening).type];
    commit(M.updateOpening(m, s.opening, { head: t.checked ? null : Math.min(def.head ?? 2.2, M.ceilingOf(m)) }));
    return;
  }
  if (key === 'op-glasstop') { commit(M.updateOpening(m, s.opening, { glassTop: t.checked })); return; }
  if (key === 'fx-type') {
    const def = FIXTURE_TYPES[t.value];
    const fx = m.fixtures.find((f) => f.id === s.fixture);
    const patch = { type: t.value, z0: def.z0, z1: def.z1 };
    // el muro colgante cruza el ambiente: al pasar a (o desde) ese tipo se reinician sus medidas
    if ((def.depth === 'across') !== (FIXTURE_TYPES[fx.type]?.depth === 'across')) {
      const g = M.fixtureGeom(m, fx);
      patch.w = def.w;
      patch.depth = def.depth === 'across' ? M.acrossDepth(m, fx.room, M.add(g.P0, M.mul(g.u, def.w / 2)), g.nIn) : def.depth;
    }
    commit(M.updateFixture(m, s.fixture, patch));
    return;
  }
  if (key === 'fx-ceil') {
    const fx = m.fixtures.find((f) => f.id === s.fixture);
    commit(M.updateFixture(m, s.fixture, { z1: t.checked ? null : Math.max((fx.z0 || 0) + 0.5, 2.2) }));
    return;
  }
  if (!Number.isFinite(v)) { renderPanel(); return; }
  if (key.startsWith('fx-gap-')) {
    // fx-gap-b-<id>: el vano está antes (en el sentido del borde); fx-gap-a-<id>: después
    const [, , side, ...rest] = key.split('-');
    const op = m.openings.find((o) => o.id === rest.join('-'));
    const fx = m.fixtures.find((f) => f.id === s.fixture);
    if (op && fx) commit(M.updateFixture(m, fx.id, { t: side === 'b' ? op.t + op.w + v : op.t - v - fx.w }));
    return;
  }
  const d = room && M.roomDims(room.poly);
  switch (key) {
    case 'w': commit(M.moveSide(m, s.room, state.anchorW, v - d.w, state.mode)); break;
    case 'd': commit(M.moveSide(m, s.room, state.anchorD, v - d.d, state.mode)); break;
    case 'thick': commit(M.setWallThickness(m, s.room, s.edge, Math.max(0, v))); break;
    case 'vx': case 'vy': {
      const p = [...room.poly[s.vertex]];
      p[key === 'vx' ? 0 : 1] = v;
      const next = M.setVertex(m, s.room, s.vertex, p);
      const Q = M.polyOf(next, s.room);
      const k = Q.findIndex((q) => M.dist(q, p) < 0.002);
      commit(next, k >= 0 ? { type: 'vertex', room: s.room, vertex: k } : { type: 'room', room: s.room });
      break;
    }
    case 'op-w': commit(M.updateOpening(m, s.opening, { w: v })); break;
    case 'op-t': commit(M.updateOpening(m, s.opening, { t: v })); break;
    case 'op-r': {
      const o = m.openings.find((x) => x.id === s.opening);
      const L = M.edgeAt(M.polyOf(m, o.room), o.edge).L;
      commit(M.updateOpening(m, s.opening, { t: L - o.w - v }));
      break;
    }
    case 'op-sill': commit(M.updateOpening(m, s.opening, { sill: v })); break;
    case 'op-head': commit(M.updateOpening(m, s.opening, { head: v })); break;
    case 'op-depth': commit(M.updateOpening(m, s.opening, { depth: v })); break;
    case 'op-leaf': commit(M.updateOpening(m, s.opening, { leaves: [v, 0] })); break;
    case 'fx-w': commit(M.updateFixture(m, s.fixture, { w: v })); break;
    case 'fx-depth': commit(M.updateFixture(m, s.fixture, { depth: v })); break;
    case 'fx-t': commit(M.updateFixture(m, s.fixture, { t: v })); break;
    case 'fx-r': {
      const fx = m.fixtures.find((f) => f.id === s.fixture);
      const L = M.edgeAt(M.polyOf(m, fx.room), fx.edge).L;
      commit(M.updateFixture(m, s.fixture, { t: L - fx.w - v }));
      break;
    }
    case 'fx-z0': commit(M.updateFixture(m, s.fixture, { z0: v })); break;
    case 'fx-z1': commit(M.updateFixture(m, s.fixture, { z1: v })); break;
    case 'ceiling': commit(M.setCeiling(m, v)); break;
    default: break;
  }
});

// Tras mover un borde, vuelve a encontrarlo (los índices pueden cambiar al limpiar el polígono)
function reselectEdge(next, roomId, prev, delta) {
  const v = M.mul(prev.nIn, -delta);
  const j = M.matchEdge(next, roomId, M.add(prev.a, v), M.add(prev.b, v));
  return j >= 0 ? { type: 'edge', room: roomId, edge: j } : { type: 'room', room: roomId };
}

// Tabla de ambientes: clic selecciona, hover resalta
panel.addEventListener('mouseover', (e) => {
  const tr = e.target.closest('tr[data-room]');
  plan.highlight(tr ? tr.dataset.room : null);
});
panel.addEventListener('mouseleave', () => plan.highlight(null));
panel.addEventListener('click', (e) => {
  const tr = e.target.closest('tr[data-room]');
  if (tr) { state.sel = { type: 'room', room: tr.dataset.room }; refresh(); }
});

// ── Exportar / importar
function exportJSON() {
  const blob = new Blob([JSON.stringify(state.model, null, 1)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
const fileInput = Object.assign(document.createElement('input'), { type: 'file', accept: '.json,application/json', id: 'import-file', hidden: true });
document.body.appendChild(fileInput);
fileInput.addEventListener('change', async () => {
  const f = fileInput.files[0];
  fileInput.value = '';
  if (!f) return;
  try {
    const j = JSON.parse(await f.text());
    if (!isPlan(j)) throw new Error('El archivo no tiene un plano válido');
    commit(M.normalize(j), null);
    plan.render(state.model, state.sel, { refit: true });
  } catch (err) {
    alert(`No se pudo importar: ${err.message}`);
  }
});

// ── Teclado
function saveButton() {
  document.activeElement?.blur?.(); // aplica primero lo que se esté escribiendo en un campo
  saveNow({ manual: true });
}
$('#btn-save').addEventListener('click', saveButton);

window.addEventListener('keydown', (e) => {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); saveButton(); return; }
  if (e.target.closest('input, select, textarea')) return;
  if (!$('#plan-view').classList.contains('active')) return;
  const key = e.key;
  const ctrl = e.ctrlKey || e.metaKey;
  if (ctrl && key.toLowerCase() === 'z') { e.preventDefault(); if (e.shiftKey) redo(); else undo(); return; }
  if (ctrl && key.toLowerCase() === 'y') { e.preventDefault(); redo(); return; }
  const s = state.sel;
  if (!s) return;
  if (key === 'Escape') { state.sel = null; refresh(); return; }
  if ((key === 'Delete' || key === 'Backspace') && s.type === 'opening') {
    e.preventDefault();
    commit(M.deleteOpening(state.model, s.opening), { type: 'room', room: s.room });
    return;
  }
  if ((key === 'Delete' || key === 'Backspace') && s.type === 'fixture') {
    e.preventDefault();
    commit(M.deleteFixture(state.model, s.fixture), { type: 'room', room: s.room });
    return;
  }
  const dir = { ArrowRight: [1, 0], ArrowLeft: [-1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] }[key];
  if (!dir) return;
  const step = e.shiftKey ? 0.1 : 0.01;
  const m = state.model;
  if (s.type === 'edge') {
    const ed = M.edgeAt(M.polyOf(m, s.room), s.edge);
    const k = M.dot(dir, M.mul(ed.nIn, -1));
    if (Math.abs(k) < 0.5) return;
    e.preventDefault();
    const next = M.moveEdge(m, s.room, s.edge, Math.sign(k) * step, state.mode);
    commit(next, reselectEdge(next, s.room, ed, Math.sign(k) * step));
  } else if (s.type === 'vertex') {
    e.preventDefault();
    const p = M.add(M.polyOf(m, s.room)[s.vertex], M.mul(dir, step));
    const next = M.setVertex(m, s.room, s.vertex, p);
    const k = M.polyOf(next, s.room).findIndex((q) => M.dist(q, p) < 0.002);
    commit(next, k >= 0 ? { ...s, vertex: k } : { type: 'room', room: s.room });
  } else if (s.type === 'opening') {
    const o = m.openings.find((x) => x.id === s.opening);
    const g = M.openingGeom(m, o);
    const k = M.dot(dir, g.u);
    if (Math.abs(k) < 0.5) return;
    e.preventDefault();
    commit(M.updateOpening(m, o.id, { t: o.t + Math.sign(k) * step }));
  } else if (s.type === 'fixture') {
    const f = m.fixtures.find((x) => x.id === s.fixture);
    const g = M.fixtureGeom(m, f);
    const k = M.dot(dir, g.u);
    if (Math.abs(k) < 0.5) return;
    e.preventDefault();
    commit(M.updateFixture(m, f.id, { t: f.t + Math.sign(k) * step }));
  }
});

$$('[data-zoom]').forEach((b) => b.addEventListener('click', () => {
  const z = b.dataset.zoom;
  if (z === 'in') plan.zoom(1 / 1.25); else if (z === 'out') plan.zoom(1.25); else plan.reset();
}));

// ═══════════════════════════════════════════════════════════════════════════
// Vista 3D: se genera a partir del plano (el código se carga al abrirla por primera vez)
// - "Actualizar solo" (por defecto): se regenera tras cada cambio del plano, si se está viendo.
// - Botón "Generar 3D": la regenera a pedido (para cuando la actualización automática está apagada).
// - Pestaña "2D + 3D": plano y modelo lado a lado; se edita en el plano y el 3D se actualiza.
// ═══════════════════════════════════════════════════════════════════════════
const view = {
  name: 'plan',
  v3d: null,
  built: null, // plano con el que se generó el 3D actual
  timer: null,
  auto: localStorage.getItem(`${STORAGE_KEY}-3d-auto`) !== '0',
};
const showing3D = () => view.name === '3d' || view.name === 'split';

async function ensure3D() {
  if (view.v3d) return view.v3d;
  const { createView3D } = await import('./view3d.js');
  view.v3d ||= createView3D($('#three-stage'), {
    onRoomSelected: (id) => markRoomButton(id),
    onCeilingsChange: (on) => { $('#chk-ceil').checked = on; },
  });
  return view.v3d;
}

function build3D() {
  if (!view.v3d) return;
  clearTimeout(view.timer);
  const t0 = performance.now();
  view.v3d.setModel(state.model);
  view.built = state.model;
  renderRoomButtons();
  update3DStatus(performance.now() - t0);
}

// Tras cada cambio del plano
function schedule3D() {
  update3DStatus();
  if (!view.auto || !showing3D() || !view.v3d || view.built === state.model) return;
  clearTimeout(view.timer);
  view.timer = setTimeout(build3D, 150);
}

function update3DStatus(ms) {
  const fresh = view.built === state.model;
  const text = !view.built ? 'Todavía no se ha generado'
    : fresh ? `✓ Al día con el plano${ms ? ` · generado en ${Math.round(ms)} ms` : ''}`
      : view.auto ? 'Actualizando…' : 'El plano cambió: pulsa «Generar 3D»';
  for (const el of $$('.status-3d')) {
    el.className = `status-3d save ${fresh ? 'ok' : 'busy'}`;
    el.textContent = text;
  }
  $$('[data-build3d]').forEach((b) => b.classList.toggle('pending', !fresh));
  const ch = $('#ceiling-h');
  if (ch && document.activeElement !== ch) ch.value = fmt(M.ceilingOf(state.model));
}

function renderRoomButtons() {
  $('#room-buttons').innerHTML = state.model.rooms.filter((r) => r.zone !== 'ajeno').map((r) => `
    <button data-room="${esc(r.id)}"><i ${swatch(r)}></i>${esc(r.name)}</button>`).join('');
}
function useCam(v, cam) {
  v.setPreset(cam);
  $$('#room-buttons button, [data-cam]').forEach((x) => x.classList.toggle('active', x.dataset.cam === cam));
}
function markRoomButton(id) {
  $$('#room-buttons button, [data-cam]').forEach((b) => b.classList.toggle('active', b.dataset.room === id));
}

document.addEventListener('click', async (e) => {
  const b = e.target.closest('#room-buttons button, [data-cam], [data-build3d]');
  if (!b) return;
  const v = await ensure3D();
  if (b.dataset.build3d !== undefined) { build3D(); return; }
  if (b.dataset.cam) { useCam(v, b.dataset.cam); return; }
  v.flyToRoom(b.dataset.room);
  markRoomButton(b.dataset.room);
});
$('#chk-ceil').addEventListener('change', async (e) => (await ensure3D()).setCeilings(e.target.checked));
$('#chk-labels').addEventListener('change', async (e) => (await ensure3D()).setLabels(e.target.checked));
$('#chk-auto3d').checked = view.auto;
$('#chk-auto3d').addEventListener('change', (e) => {
  view.auto = e.target.checked;
  localStorage.setItem(`${STORAGE_KEY}-3d-auto`, view.auto ? '1' : '0');
  schedule3D();
});
$('#ceiling-h').addEventListener('change', (e) => {
  const v = parseFloat(e.target.value);
  if (Number.isFinite(v) && Math.abs(v - M.ceilingOf(state.model)) > 1e-4) commit(M.setCeiling(state.model, v));
  else update3DStatus();
});

// ── Pestañas: Plano 2D · Modelo 3D · 2D + 3D
async function setView(name) {
  view.name = name;
  const split = name === 'split';
  $$('.tabs button').forEach((b) => {
    const on = b.dataset.view === name;
    b.classList.toggle('active', on);
    b.setAttribute('aria-selected', on);
  });
  $('#plan-view').classList.toggle('active', name === 'plan' || split);
  $('#plan-view').classList.toggle('split', split);
  $('#three-view').classList.toggle('active', name === '3d');
  // en "2D + 3D" el lienzo del 3D se muda al lado del plano
  const stage3 = $('#three-stage');
  if (split) $('#plan-view').insertBefore(stage3, $('#plan-panel'));
  else $('#three-view').insertBefore(stage3, $('#three-panel'));
  $('#hint').textContent = name === 'plan'
    ? 'Clic: seleccionar · arrastra paredes y esquinas · rueda: zoom · arrastra el fondo: mover la vista'
    : name === '3d' ? 'Arrastra para girar · rueda: zoom · clic derecho: desplazar · doble clic en un piso para entrar'
      : 'Edita en el plano: el 3D se actualiza solo · en el 3D arrastra para girar';
  history.replaceState(null, '', name === '3d' ? '#3d' : split ? '#2d3d' : '#plano');
  if (showing3D()) {
    const v = await ensure3D();
    if (!view.built || (view.auto && view.built !== state.model)) build3D();
    if (split) useCam(v, 'general'); // al lado del plano se ve la casa completa
    v.start();
  } else view.v3d?.stop();
}
$$('.tabs button').forEach((b) => b.addEventListener('click', () => setView(b.dataset.view)));

// ═══════════════════════════════════════════════════════════════════════════
// Arranque
// ═══════════════════════════════════════════════════════════════════════════
const init = await loadInitial();
state.model = init.model;
plan.render(state.model, null, { refit: true });
renderPanel();
setStatus(init.cls, init.text);
setView({ '#3d': '3d', '#2d3d': 'split' }[location.hash] || 'plan');
if (init.saveNow) {
  // versión del navegador más nueva que el archivo, elementos nuevos agregados o sin archivo: se guarda de inmediato
  state.dirty = true;
  writeLocal(payload());
  saveNow({ manual: true });
}
