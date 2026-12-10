// npm run validar [-- ruta/al/plano.json] [--normalizar] [--inicial]
//
// Revisa un plano (por defecto data/plano.json) y lista errores (✖), avisos (⚠) y un resumen de ambientes.
//   --normalizar  reescribe el archivo ya normalizado: vanos y empotrados anclados a bordes, polígonos orientados, ids
//   --inicial     además lo copia a data/plano-inicial.json (el botón "Volver al plano inicial" vuelve a él)
// Sale con código 1 si hay errores.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as M from '../src/plan-model.js';
import { OPENING_TYPES, FIXTURE_TYPES, ZONES } from '../src/house.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const file = path.resolve(root, args.find((a) => !a.startsWith('--')) || 'data/plano.json');
const NORMALIZE = args.includes('--normalizar') || args.includes('--inicial');
const INITIAL = args.includes('--inicial');

const errors = [];
const warns = [];
const err = (s) => errors.push(s);
const warn = (s) => warns.push(s);
const f2 = (n) => n.toFixed(2);
const SIDE = { s: 'frente', n: 'fondo', w: 'izquierda', e: 'derecha' };

// Texturas disponibles (claves de src/textures.js)
const TEXTURES = [...fs.readFileSync(path.join(root, 'src/textures.js'), 'utf8').matchAll(/^\s+(\w+):\s*(?:planks|tiles|solid|stone)\(/gm)].map((m) => m[1]);

let raw;
try {
  raw = JSON.parse(fs.readFileSync(file, 'utf8'));
} catch (e) {
  console.log(e.code === 'ENOENT'
    ? `✖ Todavía no existe ${path.relative(root, file)}. Escríbelo con el formato de references/formato-plano.md (skill casa3d); mientras tanto la página muestra la casa de ejemplo.`
    : `✖ No se pudo leer ${path.relative(root, file)}: ${e.message}`);
  process.exit(1);
}

// ── 1. Estructura
const isPt = (p) => Array.isArray(p) && p.length === 2 && p.every(Number.isFinite);
if (!Array.isArray(raw.footprint) || raw.footprint.length < 3 || !raw.footprint.every(isPt)) err('footprint: debe ser una lista de 3 o más puntos [x, y]');
if (!Array.isArray(raw.rooms) || !raw.rooms.length) err('rooms: debe haber al menos un ambiente');
const ids = new Set();
for (const r of raw.rooms || []) {
  const who = `Ambiente "${r.name || r.id}"`;
  if (!r.id || typeof r.id !== 'string') err(`${who}: falta "id"`);
  else if (ids.has(r.id)) err(`${who}: el id "${r.id}" está repetido`);
  ids.add(r.id);
  if (!r.name) warn(`${who}: sin "name"`);
  if (!ZONES[r.zone]) warn(`${who}: zona "${r.zone}" desconocida (usa ${Object.keys(ZONES).join(', ')})`);
  if (!Array.isArray(r.poly) || r.poly.length < 3 || !r.poly.every(isPt)) err(`${who}: "poly" debe tener 3 o más puntos [x, y]`);
  if (r.open && !['sky', 'poly'].includes(r.open)) warn(`${who}: open "${r.open}" desconocido (sky = sin techo, poly = policarbonato)`);
  if (r.floor && !TEXTURES.includes(r.floor)) warn(`${who}: piso "${r.floor}" no existe (hay: ${TEXTURES.join(', ')})`);
  for (const b of r.wallFinish || []) {
    if (!TEXTURES.includes(b.tex)) warn(`${who}: enchape "${b.tex}" no existe (hay: ${TEXTURES.join(', ')})`);
    if (!(b.z1 > b.z0)) warn(`${who}: enchape con z1 <= z0`);
  }
  if (r.slope && !['s', 'n', 'w', 'e'].includes(r.slope.low ?? 's')) warn(`${who}: slope.low debe ser s, n, w o e`);
}
for (const o of raw.openings || []) if (!OPENING_TYPES[o.type]) err(`Vano ${o.id || ''} en "${o.room}": tipo "${o.type}" desconocido (${Object.keys(OPENING_TYPES).join(', ')})`);
for (const f of raw.fixtures || []) if (!FIXTURE_TYPES[f.type]) err(`Empotrado ${f.id || ''} en "${f.room}": tipo "${f.type}" desconocido (${Object.keys(FIXTURE_TYPES).join(', ')})`);
if (errors.length) finish(null);

// ── 2. Normalizar (orienta polígonos y ancla los vanos dados en coordenadas absolutas)
const quietWarn = console.warn;
console.warn = () => {};
let m;
try {
  m = M.normalize(raw);
} catch (e) {
  err(`No se pudo normalizar el plano: ${e.message}`);
  finish(null);
}
// vanos / empotrados en coordenadas absolutas que no caen sobre un borde
for (const [list, kind] of [[raw.openings || [], 'Vano'], [raw.fixtures || [], 'Empotrado']]) {
  for (const o of list) {
    if (!o.side) continue;
    const room = m.rooms.find((r) => r.id === o.room);
    if (!room) { err(`${kind} ${o.type} en "${o.room}": ese ambiente no existe`); continue; }
    if (M.fromAbsolute(m, o)) continue;
    const spans = room.poly.map((_, j) => M.edgeAt(room.poly, j)).filter((e) => M.sideOf(e.nIn) === o.side).map((e) => {
      const horiz = o.side === 's' || o.side === 'n';
      const [p, q] = horiz ? [e.a[0], e.b[0]] : [e.a[1], e.b[1]];
      return `${f2(Math.min(p, q))}–${f2(Math.max(p, q))} (en ${horiz ? 'y' : 'x'} = ${f2(horiz ? e.a[1] : e.a[0])})`;
    });
    err(`${kind} ${o.type} en "${room.name}", lado ${SIDE[o.side] || o.side}, tramo ${f2(o.a)}–${f2(o.b)}: no cae sobre ningún borde de ese lado. `
      + (spans.length ? `Bordes de ese lado: ${spans.join(', ')}` : 'El ambiente no tiene bordes de ese lado.'));
  }
}
console.warn = quietWarn;

// ── 3. Geometría de ambientes
const H = M.ceilingOf(m);
const fp = m.footprint;
const inside = (p, poly) => M.pointInPoly(p, poly);
const segX = (a, b, c, d) => {
  const d1 = M.cross(M.sub(b, a), M.sub(c, a)), d2 = M.cross(M.sub(b, a), M.sub(d, a));
  const d3 = M.cross(M.sub(d, c), M.sub(a, c)), d4 = M.cross(M.sub(d, c), M.sub(b, c));
  return d1 * d2 < -1e-9 && d3 * d4 < -1e-9;
};
for (const r of m.rooms) {
  const c = M.centroid(r.poly);
  // dentro del contorno (cada esquina, corrida 1 mm hacia el centro del ambiente)
  const out = r.poly.filter((p) => !inside(M.add(p, M.mul(M.sub(c, p), 0.001 / Math.max(1e-6, M.dist(c, p)))), fp));
  if (out.length) err(`"${r.name}": ${out.length} esquina(s) fuera del contorno de la casa, p. ej. [${out[0].map(f2).join(', ')}]`);
  // polígono que se cruza a sí mismo
  const n = r.poly.length;
  for (let i = 0; i < n; i++) for (let j = i + 2; j < n; j++) {
    if (i === 0 && j === n - 1) continue;
    if (segX(r.poly[i], r.poly[(i + 1) % n], r.poly[j], r.poly[(j + 1) % n])) { err(`"${r.name}": el polígono se cruza a sí mismo (bordes ${i} y ${j})`); i = n; break; }
  }
  if (M.polyArea(r.poly) < 0.3) warn(`"${r.name}": área muy chica (${f2(M.polyArea(r.poly))} m²)`);
}
// ambientes encimados (muestreo cada 5 cm)
for (let i = 0; i < m.rooms.length; i++) for (let j = i + 1; j < m.rooms.length; j++) {
  const A = m.rooms[i], B = m.rooms[j];
  const a = M.bbox([A.poly]), b = M.bbox([B.poly]);
  const x0 = Math.max(a.minX, b.minX), x1 = Math.min(a.maxX, b.maxX), y0 = Math.max(a.minY, b.minY), y1 = Math.min(a.maxY, b.maxY);
  if (x1 - x0 < 0.02 || y1 - y0 < 0.02) continue;
  let hits = 0;
  for (let x = x0 + 0.025; x < x1; x += 0.05) for (let y = y0 + 0.025; y < y1; y += 0.05) if (inside([x, y], A.poly) && inside([x, y], B.poly)) hits++;
  const area = hits * 0.0025;
  if (area > 0.02) err(`"${A.name}" y "${B.name}" se enciman (~${f2(area)} m²)`);
}

// ── 4. Muros: qué hay del otro lado de cada borde
for (const r of m.rooms) {
  r.poly.forEach((_, j) => {
    const e = M.edgeAt(r.poly, j);
    if (e.L < 0.05) return;
    const fac = M.facingEdges(m, r.id, j, 0.6);
    // tramos sin nada enfrente: rayos hacia afuera cada 5 cm (sirve también para muros en diagonal);
    // los angostos (≤ 35 cm) son el canto de un muro que llega en T y se ignoran
    const out = M.mul(e.nIn, -1);
    const gaps = [];
    let run = null;
    for (let s = 0.025; s < e.L; s += 0.05) {
      const free = M.wallDepth(m, r.id, M.add(M.add(e.a, M.mul(e.u, s)), M.mul(out, 0.001)), out, Infinity) > 0.6;
      if (free) run ||= [s - 0.025, s + 0.025]; else if (run) { gaps.push(run); run = null; }
      if (run) run[1] = Math.min(e.L, s + 0.025);
    }
    if (run) gaps.push(run);
    for (let k = gaps.length - 1; k >= 0; k--) if (gaps[k][1] - gaps[k][0] <= 0.35) gaps.splice(k, 1);
    const where = `"${r.name}", borde ${j} (${SIDE[M.sideOf(e.nIn)] || 'diagonal'}, ${f2(e.L)} m)`;
    for (const [a, b] of gaps) warn(`${where}: entre ${f2(a)} y ${f2(b)} m del borde no hay nada enfrente a menos de 60 cm (¿falta un ambiente, o el muro es más grueso?)`);
    for (const f of fac) if (f.d > 0.45) warn(`${where}: muro de ${f2(f.d)} m hacia ${M.roomName(m, f.ref)} (¿muy grueso?)`);
  });
}

// ── 5. Vanos y empotrados
const isDoorish = (o) => (o.sill || 0) < 0.01;
for (const o of m.openings) {
  const def = OPENING_TYPES[o.type];
  const room = m.rooms.find((r) => r.id === o.room);
  const name = `${def.label} de "${room?.name ?? o.room}"`;
  if (!room) { err(`${name}: el ambiente no existe`); continue; }
  if (!(o.edge >= 0 && o.edge < room.poly.length)) { err(`${name}: borde ${o.edge} no existe`); continue; }
  const e = M.edgeAt(room.poly, o.edge);
  if (o.t < -0.005 || o.t + o.w > e.L + 0.005) err(`${name}: se sale de su pared (t ${f2(o.t)} + w ${f2(o.w)} > ${f2(e.L)} m)`);
  const g = M.openingGeom(m, o);
  const fac = M.facingEdges(m, o.room, o.edge, 0.8);
  const mid = o.t + o.w / 2;
  if (!fac.some((f) => f.lo <= mid && f.hi >= mid)) warn(`${name}: no hay nada del otro lado del muro a menos de 80 cm (¿da a un hueco?)`);
  if (o.head !== null && o.head !== undefined && o.head > H + 1e-3) warn(`${name}: dintel ${f2(o.head)} m sobre el techo (${f2(H)} m); se recorta al techo`);
  if ((o.sill || 0) >= M.headOf(m, o)) err(`${name}: alféizar (${f2(o.sill)}) por encima del dintel`);
  if (def.door && o.w < 0.55) warn(`${name}: puerta muy angosta (${f2(o.w)} m)`);
  if (o.leaves && Math.abs(o.leaves[0] + o.leaves[1] - o.w) > 0.01) warn(`${name}: las hojas no suman el ancho del vano`);
  for (const p of m.openings) {
    if (p === o || p.room !== o.room || p.edge !== o.edge || p.id < o.id) continue;
    if (Math.min(o.t + o.w, p.t + p.w) - Math.max(o.t, p.t) > 0.01) warn(`${name} y ${OPENING_TYPES[p.type].label} se enciman en la misma pared`);
  }
  if (g && g.d > 0.6) warn(`${name}: muro de ${f2(g.d)} m`);
}
for (const fx of m.fixtures || []) {
  const def = FIXTURE_TYPES[fx.type];
  const room = m.rooms.find((r) => r.id === fx.room);
  const name = `${def.label} de "${room?.name ?? fx.room}"`;
  if (!room) { err(`${name}: el ambiente no existe`); continue; }
  const e = M.edgeAt(room.poly, fx.edge);
  if (fx.t < -0.005 || fx.t + fx.w > e.L + 0.005) err(`${name}: se sale de su pared`);
  const room2 = M.acrossDepth(m, fx.room, M.add(e.a, M.mul(e.u, fx.t + fx.w / 2)), e.nIn);
  if (fx.depth > room2 + 0.01) warn(`${name}: fondo ${f2(fx.depth)} m mayor que el ambiente (${f2(room2)} m)`);
}
// cada ambiente necesita por dónde entrar (puerta o vano a nivel del piso, propio o del vecino)
for (const r of m.rooms) {
  if (r.zone === 'ajeno') continue;
  const reach = m.openings.some((o) => {
    if (!isDoorish(o)) return false;
    if (o.room === r.id) return true;
    const g = M.openingGeom(m, o);
    if (!g) return false;
    const far = M.add(M.add(g.P0, M.mul(g.u, o.w / 2)), M.mul(g.m, g.d + 0.05));
    return M.pointInPoly(far, r.poly);
  });
  const touches = m.rooms.some((q) => q !== r && r.poly.some((_, j) => M.facingEdges(m, r.id, j).some((f) => f.ref === q.id && f.d <= 0.01)));
  if (!reach && !touches) warn(`"${r.name}": no tiene puerta ni vano (ni ambiente pegado sin muro)`);
}

finish(m);

function finish(model) {
  if (model) {
    const listed = model.rooms.filter((r) => r.zone !== 'ajeno');
    console.log(`\n${model.name || '(sin nombre)'} · techo ${f2(M.ceilingOf(model))} m · ${model.rooms.length} ambientes · ${model.openings.length} vanos · ${(model.fixtures || []).length} empotrados\n`);
    console.log('  Ambiente'.padEnd(34) + 'Zona'.padEnd(11) + 'Medidas'.padEnd(16) + 'm²');
    for (const r of model.rooms) {
      const d = M.roomDims(r.poly);
      console.log(`  ${(r.name + (r.open ? ' (abierto)' : '')).slice(0, 31).padEnd(32)}${String(r.zone).padEnd(11)}${`${f2(d.w)} × ${f2(d.d)}${d.isRect ? '' : '*'}`.padEnd(16)}${M.polyArea(r.poly).toFixed(1)}`);
    }
    const byType = {};
    for (const o of model.openings) byType[OPENING_TYPES[o.type].label] = (byType[OPENING_TYPES[o.type].label] || 0) + 1;
    console.log(`\n  Vanos: ${Object.entries(byType).map(([k, v]) => `${v} ${k.toLowerCase()}`).join(' · ') || 'ninguno'}`);
    console.log(`  Área útil ${M.usefulArea(model).toFixed(1)} m² (${listed.length} ambientes) · área total con muros ${M.builtArea(model).toFixed(1)} m²`);
  }
  if (warns.length) { console.log(`\nAvisos (${warns.length}):`); for (const w of warns) console.log(`  ⚠ ${w}`); }
  if (errors.length) { console.log(`\nErrores (${errors.length}):`); for (const e of errors) console.log(`  ✖ ${e}`); }
  if (!errors.length) console.log(`\n✓ Sin errores${warns.length ? ' (revisa los avisos)' : ''}.`);
  if (model && !errors.length && NORMALIZE) {
    const out = { ...model };
    delete out.version;
    const text = JSON.stringify(out, null, 2).replace(/\[\s+(-?[\d.e-]+),\s+(-?[\d.e-]+)\s+\]/g, '[$1, $2]') + '\n';
    fs.writeFileSync(file, text);
    console.log(`  Normalizado: ${path.relative(root, file)}`);
    if (INITIAL) {
      fs.writeFileSync(path.join(root, 'data', 'plano-inicial.json'), text);
      console.log('  Copiado a data/plano-inicial.json');
    }
  }
  process.exit(errors.length ? 1 : 0);
}
