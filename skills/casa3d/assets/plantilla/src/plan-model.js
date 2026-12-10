// Modelo editable del plano: geometría y operaciones (funciones puras: devuelven una copia).
//
// - Ambientes: polígonos interiores, en sentido antihorario (el interior queda a la izquierda de cada borde).
// - Contorno: polígono exterior de la casa, en sentido horario (su normal "izquierda" apunta hacia afuera).
// - Muros: lo que queda entre el contorno y los ambientes (no se guardan aparte).
// - Vanos (puertas, ventanas…): anclados a un borde de un ambiente → { room, edge, t, w }.
// - Empotrados (closets, muebles fijos): también anclados a un borde, hacia dentro del ambiente → { room, edge, t, w, depth }.
import { OPENING_TYPES, FIXTURE_TYPES, CEIL } from './house.js';

export const FOOT = 'footprint';

// Altura piso-techo del plano (editable en el 3D) y dintel efectivo de un vano (null = hasta el techo)
export const ceilingOf = (model) => model.height ?? CEIL;
export const headOf = (model, op) => Math.min(op.head ?? Infinity, ceilingOf(model));
// Todo lo que va anclado a un borde
const anchored = (model) => [...model.openings, ...(model.fixtures || [])];

// ── Vectores
export const sub = (a, b) => [a[0] - b[0], a[1] - b[1]];
export const add = (a, b) => [a[0] + b[0], a[1] + b[1]];
export const mul = (a, k) => [a[0] * k, a[1] * k];
export const dot = (a, b) => a[0] * b[0] + a[1] * b[1];
export const cross = (a, b) => a[0] * b[1] - a[1] * b[0];
export const len = (a) => Math.hypot(a[0], a[1]);
export const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
export const r3 = (v) => Math.round(v * 1000) / 1000;
export const rp = (p) => [r3(p[0]), r3(p[1])];
export const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
export const clone = (o) => JSON.parse(JSON.stringify(o));

// ── Polígonos
export function signedArea(poly) {
  let s = 0;
  for (let i = 0; i < poly.length; i++) {
    const [x1, y1] = poly[i];
    const [x2, y2] = poly[(i + 1) % poly.length];
    s += x1 * y2 - x2 * y1;
  }
  return s / 2;
}
export const polyArea = (poly) => Math.abs(signedArea(poly));

export function bbox(polys) {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const poly of polys) for (const [x, y] of poly) {
    minX = Math.min(minX, x); minY = Math.min(minY, y);
    maxX = Math.max(maxX, x); maxY = Math.max(maxY, y);
  }
  return { minX, minY, maxX, maxY, w: maxX - minX, h: maxY - minY };
}

export function centroid(poly) {
  const A = signedArea(poly);
  if (Math.abs(A) < 1e-9) {
    const s = poly.reduce((acc, p) => add(acc, p), [0, 0]);
    return mul(s, 1 / poly.length);
  }
  let cx = 0, cy = 0;
  for (let i = 0; i < poly.length; i++) {
    const [x1, y1] = poly[i];
    const [x2, y2] = poly[(i + 1) % poly.length];
    const f = x1 * y2 - x2 * y1;
    cx += (x1 + x2) * f;
    cy += (y1 + y2) * f;
  }
  return [cx / (6 * A), cy / (6 * A)];
}

export function perimeter(poly) {
  let s = 0;
  for (let i = 0; i < poly.length; i++) s += dist(poly[i], poly[(i + 1) % poly.length]);
  return s;
}

// Borde i: de poly[i] a poly[i+1]. nIn = normal izquierda (hacia el interior en polígonos antihorarios).
export function edgeAt(poly, i) {
  const n = poly.length;
  const k = ((i % n) + n) % n;
  const a = poly[k], b = poly[(k + 1) % n];
  const d = sub(b, a);
  const L = len(d);
  const u = L > 1e-9 ? [d[0] / L, d[1] / L] : [1, 0];
  return { a, b, u, nIn: [-u[1], u[0]], L, i: k };
}

// Lado de un ambiente según hacia dónde mira su interior
export function sideOf(nIn) {
  if (nIn[1] > 0.999) return 's';
  if (nIn[1] < -0.999) return 'n';
  if (nIn[0] > 0.999) return 'w';
  if (nIn[0] < -0.999) return 'e';
  return 'diag';
}
export const SIDE_NAMES = { s: 'frente', n: 'fondo', w: 'izquierda', e: 'derecha', diag: 'diagonal' };

// Borde de un lado (el más extremo y, a igualdad, el más largo)
export function findSideEdge(poly, side) {
  let best = -1, bestKey = null;
  for (let j = 0; j < poly.length; j++) {
    const e = edgeAt(poly, j);
    if (e.L < 0.01 || sideOf(e.nIn) !== side) continue;
    const pos = side === 's' ? -e.a[1] : side === 'n' ? e.a[1] : side === 'w' ? -e.a[0] : e.a[0];
    const key = [r3(pos), e.L];
    if (!bestKey || key[0] > bestKey[0] + 1e-6 || (Math.abs(key[0] - bestKey[0]) < 1e-6 && key[1] > bestKey[1])) {
      best = j; bestKey = key;
    }
  }
  return best;
}

export function pointInPoly(p, poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if ((yi > p[1]) !== (yj > p[1]) && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

// Rayo o + dir·t contra el segmento ab → t o null
function raySeg(o, dir, a, b) {
  const ab = sub(b, a);
  const den = cross(dir, ab);
  if (Math.abs(den) < 1e-12) return null;
  const ao = sub(a, o);
  const t = cross(ao, ab) / den;
  const s = cross(ao, dir) / den;
  return t > 0 && s >= -1e-9 && s <= 1 + 1e-9 ? t : null;
}

// ── Acceso al modelo
export function polyOf(model, ref) {
  return ref === FOOT ? model.footprint : model.rooms.find((r) => r.id === ref)?.poly;
}
function setPoly(model, ref, poly) {
  if (ref === FOOT) model.footprint = poly;
  else model.rooms.find((r) => r.id === ref).poly = poly;
}
export function allPolys(model) {
  return [[FOOT, model.footprint], ...model.rooms.map((r) => [r.id, r.poly])];
}
export function roomName(model, ref) {
  return ref === FOOT ? 'Exterior' : model.rooms.find((r) => r.id === ref)?.name ?? ref;
}
export function newId(model, prefix) {
  const list = prefix === 'op' ? model.openings : prefix === 'fx' ? model.fixtures || [] : model.rooms;
  let n = 0;
  for (const it of list) {
    const m = String(it.id).match(new RegExp(`^${prefix}-(\\d+)$`));
    if (m) n = Math.max(n, +m[1]);
  }
  return `${prefix}-${n + 1}`;
}

// ── Vanos
export function openingGeom(model, op) {
  const room = model.rooms.find((r) => r.id === op.room);
  if (!room || op.edge >= room.poly.length) return null;
  const e = edgeAt(room.poly, op.edge);
  const P0 = add(e.a, mul(e.u, op.t));
  const P1 = add(P0, mul(e.u, op.w));
  const m = mul(e.nIn, -1);
  const d = wallDepth(model, op.room, add(P0, mul(e.u, op.w / 2)), m);
  return { e, P0, P1, u: e.u, nIn: e.nIn, m, d, room };
}

// Empotrado: rectángulo pegado al borde, hacia el interior del ambiente
export function fixtureGeom(model, fx) {
  const room = model.rooms.find((r) => r.id === fx.room);
  if (!room || fx.edge >= room.poly.length) return null;
  const e = edgeAt(room.poly, fx.edge);
  const P0 = add(e.a, mul(e.u, fx.t));
  const P1 = add(P0, mul(e.u, fx.w));
  const k = mul(e.nIn, fx.depth);
  return { e, P0, P1, u: e.u, nIn: e.nIn, quad: [P0, P1, add(P1, k), add(P0, k)], room };
}

// Grosor del muro: distancia desde un punto del borde hasta lo que haya del otro lado
export function wallDepth(model, roomId, M, m, fallback = 0.23) {
  let best = Infinity;
  for (const [ref, poly] of allPolys(model)) {
    if (ref === roomId) continue;
    for (let j = 0; j < poly.length; j++) {
      const t = raySeg(M, m, poly[j], poly[(j + 1) % poly.length]);
      if (t !== null && t < best) best = t;
    }
  }
  if (best === Infinity || best > 0.8) return fallback;
  return best < 0.01 ? 0 : best;
}

// Posiciones absolutas de los vanos de un ambiente (para re-anclarlos si cambian sus vértices)
function captureOpenings(model, roomId) {
  const room = model.rooms.find((r) => r.id === roomId);
  if (!room) return [];
  const out = [];
  for (const op of anchored(model)) {
    if (op.room !== roomId || op.edge === undefined || op.edge >= room.poly.length) continue;
    const e = edgeAt(room.poly, op.edge);
    const P0 = add(e.a, mul(e.u, op.t));
    const P1 = add(P0, mul(e.u, op.w));
    out.push({ op, P0, P1, H: op.hinge === 'end' ? P1 : P0 });
  }
  return out;
}
function reattach(model, roomId, captured) {
  const poly = polyOf(model, roomId);
  for (const c of captured) {
    let best = null;
    for (let j = 0; j < poly.length; j++) {
      const e = edgeAt(poly, j);
      if (e.L < 1e-4) continue;
      const d0 = Math.abs(dot(sub(c.P0, e.a), e.nIn));
      const d1 = Math.abs(dot(sub(c.P1, e.a), e.nIn));
      const s0 = dot(sub(c.P0, e.a), e.u);
      const s1 = dot(sub(c.P1, e.a), e.u);
      const outside = Math.max(0, -Math.min(s0, s1)) + Math.max(0, Math.max(s0, s1) - e.L);
      const score = d0 + d1 + outside;
      if (!best || score < best.score) best = { j, score, s0, s1, e };
    }
    if (!best) continue;
    const { j, s0, s1, e } = best;
    c.op.edge = j;
    if (Array.isArray(c.op.leaves) && s0 > s1) c.op.leaves = [...c.op.leaves].reverse(); // el borde cambió de sentido
    c.op.w = r3(Math.min(Math.abs(s1 - s0), e.L));
    c.op.t = r3(clamp(Math.min(s0, s1), 0, Math.max(0, e.L - c.op.w)));
    if (c.op.hinge) {
      const sH = dot(sub(c.H, e.a), e.u);
      c.op.hinge = Math.abs(sH - Math.min(s0, s1)) < 1e-3 ? 'start' : 'end';
    }
  }
}

// Vano o empotrado en coordenadas absolutas { room, side, a, b, hinge: 'lo'|'hi' } → anclado a un borde
// (a y b son x si el lado es s/n, y si es w/e; el tramo debe caer sobre un borde de ese lado del ambiente)
export function fromAbsolute(model, o) {
  const room = model.rooms.find((r) => r.id === o.room);
  if (!room) return null;
  const P = room.poly;
  for (let j = 0; j < P.length; j++) {
    const e = edgeAt(P, j);
    if (sideOf(e.nIn) !== o.side) continue;
    const horiz = o.side === 's' || o.side === 'n';
    const A = horiz ? [o.a, e.a[1]] : [e.a[0], o.a];
    const B = horiz ? [o.b, e.a[1]] : [e.a[0], o.b];
    const sA = dot(sub(A, e.a), e.u);
    const sB = dot(sub(B, e.a), e.u);
    if (Math.min(sA, sB) < -0.005 || Math.max(sA, sB) > e.L + 0.005) continue;
    const { side, a, b, hinge, ...rest } = o;
    const out = { ...rest, edge: j, t: r3(Math.min(sA, sB)), w: r3(Math.abs(sB - sA)) };
    if (hinge) out.hinge = (hinge === 'lo') === (sA < sB) ? 'start' : 'end';
    return out;
  }
  console.warn('Vano o empotrado sin borde que lo contenga:', o);
  return null;
}

// Completa lo que falte con los valores del tipo (alturas, bisagra, fondo…)
function withDefaults(model, o, isFixture) {
  const def = (isFixture ? FIXTURE_TYPES : OPENING_TYPES)[o.type];
  if (!def) return o;
  if (isFixture) {
    if (o.depth === undefined || o.depth === 'across') {
      if (def.depth === 'across') {
        const e = edgeAt(polyOf(model, o.room), o.edge);
        o.depth = acrossDepth(model, o.room, add(e.a, mul(e.u, o.t + o.w / 2)), e.nIn);
      } else o.depth = def.depth;
    }
    if (o.z0 === undefined) o.z0 = def.z0;
    if (o.z1 === undefined) o.z1 = def.z1;
  } else {
    if (o.sill === undefined) o.sill = def.sill;
    if (o.head === undefined) o.head = def.head;
    if (def.door) { o.hinge = o.hinge || 'start'; o.swing = o.swing || 'in'; }
    if (o.type === 'niche' && o.depth === undefined) o.depth = def.depth;
  }
  return o;
}

// Orienta polígonos, convierte vanos absolutos y asigna ids
export function normalize(input) {
  const model = clone(input);
  model.version = 1;
  model.footprint = model.footprint.map(rp);
  if (signedArea(model.footprint) > 0) model.footprint.reverse();
  model.openings = model.openings || [];
  model.fixtures = model.fixtures || [];
  for (const r of model.rooms) {
    r.poly = r.poly.map(rp);
    if (signedArea(r.poly) < 0) {
      const cap = captureOpenings(model, r.id);
      r.poly.reverse();
      reattach(model, r.id, cap);
    }
  }
  model.openings = model.openings.map((o) => (o.side ? fromAbsolute(model, o) : o)).filter(Boolean).map((o) => withDefaults(model, o, false));
  for (const o of model.openings) if (!o.id) o.id = newId(model, 'op');
  model.fixtures = model.fixtures.map((f) => (f.side ? fromAbsolute(model, f) : f)).filter((f) => {
    const r = f && model.rooms.find((x) => x.id === f.room);
    return r && f.edge >= 0 && f.edge < r.poly.length;
  }).map((f) => withDefaults(model, f, true));
  for (const f of model.fixtures) if (!f.id) f.id = newId(model, 'fx');
  return model;
}

// ── Bordes enfrentados (al otro lado de un muro) y alineados
export function facingEdges(model, ref, i, maxD = 0.6) {
  const e = edgeAt(polyOf(model, ref), i);
  const m = mul(e.nIn, -1);
  const res = [];
  if (e.L < 1e-4) return res;
  for (const [qref, Q] of allPolys(model)) {
    if (qref === ref) continue;
    for (let j = 0; j < Q.length; j++) {
      const f = edgeAt(Q, j);
      if (f.L < 1e-4 || dot(f.nIn, m) < 0.999) continue;
      const d = dot(sub(f.a, e.a), m);
      if (d < -0.005 || d > maxD) continue; // d ≈ 0: ambientes que se tocan sin muro (p. ej. entrada y sala)
      const fa = dot(sub(f.a, e.a), e.u);
      const fb = dot(sub(f.b, e.a), e.u);
      const lo = Math.max(0, Math.min(fa, fb));
      const hi = Math.min(e.L, Math.max(fa, fb));
      if (hi - lo < 0.02) continue;
      res.push({ ref: qref, edge: j, d, lo, hi });
    }
  }
  return res;
}

function collinearEdges(model, ref, i) {
  if (ref === FOOT) return [];
  const e = edgeAt(polyOf(model, ref), i);
  const res = [];
  for (const r of model.rooms) {
    if (r.id === ref) continue;
    for (let j = 0; j < r.poly.length; j++) {
      const f = edgeAt(r.poly, j);
      if (f.L < 1e-4 || dot(f.nIn, e.nIn) < 0.999) continue;
      if (Math.abs(dot(sub(f.a, e.a), e.nIn)) > 0.003) continue;
      const fa = dot(sub(f.a, e.a), e.u);
      const fb = dot(sub(f.b, e.a), e.u);
      if (Math.max(fa, fb) < -0.02 || Math.min(fa, fb) > e.L + 0.02) continue;
      res.push({ ref: r.id, edge: j });
    }
  }
  return res;
}

// "Toda la pared": todos los bordes en las dos caras de la misma línea de muro
function linkedWall(model, ref, i) {
  const e0 = edgeAt(polyOf(model, ref), i);
  const m = mul(e0.nIn, -1);
  const line0 = dot(e0.a, m);
  const key = (r, j) => `${r}#${j}`;
  const seen = new Set([key(ref, i)]);
  const out = [{ ref, edge: i }];
  const queue = [{ ref, edge: i, side: 0 }];
  while (queue.length) {
    const it = queue.shift();
    for (const f of facingEdges(model, it.ref, it.edge)) {
      const fe = edgeAt(polyOf(model, f.ref), f.edge);
      if (it.side === 1 && Math.abs(dot(fe.a, m) - line0) > 0.003) continue;
      const k = key(f.ref, f.edge);
      if (seen.has(k)) continue;
      seen.add(k);
      out.push({ ref: f.ref, edge: f.edge });
      queue.push({ ref: f.ref, edge: f.edge, side: it.side ? 0 : 1 });
    }
    for (const c of collinearEdges(model, it.ref, it.edge)) {
      const k = key(c.ref, c.edge);
      if (seen.has(k)) continue;
      seen.add(k);
      out.push(c);
      queue.push({ ...c, side: it.side });
    }
  }
  return out;
}

// ── Mover un borde (con sus vecinos según el modo)
// mode: 'pared' (toda la línea de muro), 'ambiente' (solo el tramo frente a este ambiente), 'libre' (solo este borde)
export function prepareEdgeMove(model0, ref, i, mode) {
  const model = clone(model0);
  const e = edgeAt(polyOf(model, ref), i);
  const m = mul(e.nIn, -1); // + = hacia afuera del ambiente
  const flags = new Map();
  const ensure = (r) => {
    let f = flags.get(r);
    if (!f) { f = new Array(polyOf(model, r).length).fill(false); flags.set(r, f); }
    return f;
  };
  const flagEdge = (r, j) => {
    const f = ensure(r);
    f[j % f.length] = true;
    f[(j + 1) % f.length] = true;
  };

  if (mode === 'libre') {
    flagEdge(ref, i);
  } else if (mode === 'pared') {
    for (const it of linkedWall(model, ref, i)) flagEdge(it.ref, it.edge);
  } else {
    flagEdge(ref, i);
    const facing = facingEdges(model, ref, i);
    const byRef = new Map();
    for (const f of facing) {
      if (!byRef.has(f.ref)) byRef.set(f.ref, []);
      byRef.get(f.ref).push(f);
    }
    for (const [r, items] of byRef) {
      items.sort((p, q) => q.edge - p.edge); // de mayor a menor para no invalidar índices
      const cap = r === FOOT ? null : captureOpenings(model, r);
      for (const it of items) {
        const f = edgeAt(polyOf(model, r), it.edge);
        const A = add(e.a, mul(e.u, it.lo));
        const B = add(e.a, mul(e.u, it.hi));
        const sA = dot(sub(A, f.a), f.u);
        const sB = dot(sub(B, f.a), f.u);
        splitAndFlag(model, ensure(r), r, it.edge, Math.min(sA, sB), Math.max(sA, sB));
      }
      if (cap) reattach(model, r, cap);
    }
  }

  // Límites: ningún ambiente puede quedar con menos de 10 cm
  let lo = -Infinity, hi = Infinity;
  for (const [r, f] of flags) {
    if (r === FOOT) continue;
    const Q = polyOf(model, r);
    const F = [], U = [];
    Q.forEach((v, k) => (f[k] ? F : U).push(dot(v, m)));
    if (!F.length) continue;
    const Uf = U.filter((x) => F.every((y) => Math.abs(x - y) > 1e-4));
    if (!Uf.length) continue;
    const minF = Math.min(...F), maxF = Math.max(...F), minU = Math.min(...Uf), maxU = Math.max(...Uf);
    if (minF >= maxU - 1e-6) lo = Math.max(lo, 0.1 - (minF - maxU));
    else if (maxF <= minU + 1e-6) hi = Math.min(hi, minU - maxF - 0.1);
  }
  // Solo el borde: no puede atravesar lo que tiene enfrente
  if (mode === 'libre') {
    for (const f of facingEdges(model, ref, i)) hi = Math.min(hi, Math.max(0, f.d));
  }

  // Líneas paralelas que no se mueven (para imantar)
  const snapLines = [];
  for (const [r, Q] of allPolys(model)) {
    const f = flags.get(r);
    for (let j = 0; j < Q.length; j++) {
      const g = edgeAt(Q, j);
      if (g.L < 0.05 || Math.abs(cross(g.u, e.u)) > 1e-3) continue;
      if (f && f[j] && f[(j + 1) % Q.length]) continue;
      const off = r3(dot(g.a, m));
      if (!snapLines.includes(off)) snapLines.push(off);
    }
  }

  return { base: model, flags, m, u: e.u, line0: dot(e.a, m), lo, hi, ref, edge: i, snapLines };
}

// Inserta vértices para que el tramo [s0, s1] del borde j sea un borde propio y lo marca para mover
function splitAndFlag(model, f, r, j, s0, s1) {
  const Q = polyOf(model, r);
  const e = edgeAt(Q, j);
  const a0 = clamp(s0, 0, e.L), a1 = clamp(s1, 0, e.L);
  const atStart = a0 < 0.005;
  const atEnd = a1 > e.L - 0.005;
  const A = rp(add(e.a, mul(e.u, a0)));
  const B = rp(add(e.a, mul(e.u, a1)));
  const ins = [];
  const insF = [];
  if (atStart) f[j] = true; else { ins.push([...A], [...A]); insF.push(false, true); }
  if (atEnd) f[(j + 1) % Q.length] = true; else { ins.push([...B], [...B]); insF.push(true, false); }
  Q.splice(j + 1, 0, ...ins);
  f.splice(j + 1, 0, ...insF);
}

export function applyEdgeMove(prep, delta) {
  const d = clamp(delta, prep.lo, prep.hi);
  const model = clone(prep.base);
  const v = mul(prep.m, d);
  for (const [r, f] of prep.flags) {
    const Q = polyOf(model, r);
    for (let k = 0; k < Q.length; k++) if (f[k]) Q[k] = add(Q[k], v);
  }
  // Los vanos de bordes cuyo inicio se movió conservan su posición absoluta
  for (const op of anchored(model)) {
    const f = prep.flags.get(op.room);
    if (!f) continue;
    const Qb = polyOf(prep.base, op.room);
    const eb = edgeAt(Qb, op.edge);
    if (f[op.edge]) op.t -= dot(v, eb.u);
    const L = edgeAt(polyOf(model, op.room), op.edge).L;
    op.w = Math.min(op.w, L);
    op.t = clamp(op.t, 0, Math.max(0, L - op.w));
  }
  return { model, delta: d };
}

// Bordes que se mueven (para resaltarlos mientras se arrastra)
export function movingSegments(model, prep) {
  const segs = [];
  for (const [r, f] of prep.flags) {
    const Q = polyOf(model, r);
    if (!Q) continue;
    for (let k = 0; k < Q.length; k++) {
      if (f[k] && f[(k + 1) % Q.length] && dist(Q[k], Q[(k + 1) % Q.length]) > 0.01) segs.push([Q[k], Q[(k + 1) % Q.length]]);
    }
  }
  return segs;
}

// ── Limpieza: quita vértices repetidos o alineados y redondea al milímetro
function cleanupPoly(P) {
  const Q = P.map(rp);
  let changed = true;
  while (changed && Q.length > 3) {
    changed = false;
    for (let k = 0; k < Q.length; k++) {
      const a = Q[(k - 1 + Q.length) % Q.length], b = Q[k], c = Q[(k + 1) % Q.length];
      if (dist(a, b) < 0.0005 || Math.abs(cross(sub(b, a), sub(c, b))) < 1e-6) {
        Q.splice(k, 1);
        changed = true;
        break;
      }
    }
  }
  return Q;
}

export function finalize(model0) {
  const model = clone(model0);
  model.footprint = cleanupPoly(model.footprint);
  for (const r of model.rooms) {
    const cap = captureOpenings(model, r.id);
    r.poly = cleanupPoly(r.poly);
    reattach(model, r.id, cap);
  }
  for (const op of anchored(model)) {
    op.t = r3(op.t);
    op.w = r3(op.w);
  }
  return model;
}

// Índice del borde que contiene el segmento ab (tras limpiar el polígono)
export function matchEdge(model, ref, a, b) {
  const P = polyOf(model, ref);
  if (!P) return -1;
  const mid = mul(add(a, b), 0.5);
  const u = sub(b, a);
  let best = -1, bestD = Infinity;
  for (let j = 0; j < P.length; j++) {
    const e = edgeAt(P, j);
    if (len(u) > 1e-6 && dot(e.u, u) / len(u) < 0.99) continue;
    const s = dot(sub(mid, e.a), e.u);
    const d = Math.abs(dot(sub(mid, e.a), e.nIn)) + Math.max(0, -s) + Math.max(0, s - e.L);
    if (d < bestD) { bestD = d; best = j; }
  }
  return best;
}

// ── Operaciones del editor
export function moveEdge(model, ref, i, delta, mode) {
  return finalize(applyEdgeMove(prepareEdgeMove(model, ref, i, mode), delta).model);
}

export function moveSide(model, roomId, side, delta, mode) {
  const j = findSideEdge(polyOf(model, roomId), side);
  return j < 0 ? model : moveEdge(model, roomId, j, delta, mode);
}

export function moveVertex(model0, ref, k, p) {
  const model = clone(model0);
  const Q = polyOf(model, ref);
  const old = Q[k];
  Q[k] = p;
  if (ref !== FOOT) {
    const Qb = polyOf(model0, ref);
    for (const op of anchored(model)) {
      if (op.room !== ref) continue;
      if (op.edge === k) op.t -= dot(sub(p, old), edgeAt(Qb, k).u);
      const L = edgeAt(Q, op.edge).L;
      op.w = Math.min(op.w, L);
      op.t = clamp(op.t, 0, Math.max(0, L - op.w));
    }
  }
  return model;
}

export function setVertex(model, ref, k, p) {
  return finalize(moveVertex(model, ref, k, rp(p)));
}

// Convierte una esquina en diagonal (chaflán) de tamaño s
export function chamfer(model0, ref, k, s) {
  const model = clone(model0);
  const Q = polyOf(model, ref);
  const n = Q.length;
  const prev = Q[(k - 1 + n) % n], cur = Q[k], next = Q[(k + 1) % n];
  const maxS = Math.min(dist(prev, cur), dist(next, cur)) - 0.05;
  const size = clamp(s, 0.05, Math.max(0.05, maxS));
  const v1 = rp(add(cur, mul(sub(prev, cur), size / dist(prev, cur))));
  const v2 = rp(add(cur, mul(sub(next, cur), size / dist(next, cur))));
  const cap = ref === FOOT ? null : captureOpenings(model, ref);
  Q.splice(k, 1, v1, v2);
  if (cap) reattach(model, ref, cap);
  return finalize(model);
}

// Grosor de un muro: mueve lo que está enfrente del borde
export function setWallThickness(model0, ref, i, thickness) {
  let facing = facingEdges(model0, ref, i);
  if (!facing.length) return model0;
  // los ambientes pegados sin muro no se tocan si hay muro en otro tramo
  if (facing.some((f) => f.d > 0.01)) facing = facing.filter((f) => f.d > 0.01);
  const model = clone(model0);
  const e = edgeAt(polyOf(model, ref), i);
  const m = mul(e.nIn, -1);
  for (const f of facing) {
    const Q = polyOf(model, f.ref);
    const v = mul(m, thickness - f.d);
    const k0 = f.edge, k1 = (f.edge + 1) % Q.length;
    Q[k0] = add(Q[k0], v);
    Q[k1] = add(Q[k1], v);
  }
  return finalize(model);
}

export function addRoom(model0, center) {
  const model = clone(model0);
  const id = newId(model, 'amb');
  const [cx, cy] = center.map((v) => Math.round(v * 10) / 10);
  model.rooms.push({ id, name: 'Ambiente nuevo', zone: 'social', poly: [[cx - 1, cy - 1], [cx + 1, cy - 1], [cx + 1, cy + 1], [cx - 1, cy + 1]] });
  return { model, id };
}

// Desplaza un ambiente entero (solo ese ambiente; sus vanos lo acompañan)
export function translateRoom(model0, id, dx, dy) {
  const model = clone(model0);
  const r = model.rooms.find((x) => x.id === id);
  if (r) r.poly = r.poly.map(([x, y]) => [r3(x + dx), r3(y + dy)]);
  return model;
}

// Quita una esquina (el polígono necesita al menos 3)
export function deleteVertex(model0, ref, k) {
  const model = clone(model0);
  const Q = polyOf(model, ref);
  if (!Q || Q.length <= 3) return model0;
  const cap = ref === FOOT ? null : captureOpenings(model, ref);
  Q.splice(k, 1);
  if (cap) reattach(model, ref, cap);
  return finalize(model);
}

export function roomDims(poly) {
  const b = bbox([poly]);
  return { w: b.w, d: b.h, isRect: poly.length === 4 && Math.abs(polyArea(poly) - b.w * b.h) < 1e-4 };
}

export function deleteRoom(model0, id) {
  const model = clone(model0);
  model.rooms = model.rooms.filter((r) => r.id !== id);
  model.openings = model.openings.filter((o) => o.room !== id);
  model.fixtures = (model.fixtures || []).filter((f) => f.room !== id);
  return model;
}

export function addOpening(model0, roomId, edge, type) {
  const model = clone(model0);
  const def = OPENING_TYPES[type];
  const e = edgeAt(polyOf(model, roomId), edge);
  const w = r3(Math.min(def.w, Math.max(0.3, e.L - 0.1)));
  const op = { id: newId(model, 'op'), room: roomId, edge, t: r3(Math.max(0, (e.L - w) / 2)), w, type, sill: def.sill, head: def.head };
  if (def.door) { op.hinge = 'start'; op.swing = 'in'; }
  if (type === 'niche') op.depth = def.depth;
  model.openings.push(op);
  return { model, id: op.id };
}

export function updateOpening(model0, id, patch) {
  const model = clone(model0);
  const op = model.openings.find((o) => o.id === id);
  if (!op) return model0;
  Object.assign(op, patch);
  const def = OPENING_TYPES[op.type];
  if (def.door) {
    op.hinge = op.hinge || 'start';
    op.swing = op.swing || 'in';
  } else {
    for (const k of ['hinge', 'swing', 'leaves', 'glassTop']) delete op[k];
  }
  if (!op.leaves) delete op.leaves;
  if (!op.glassTop) delete op.glassTop;
  if (op.type === 'niche') op.depth = op.depth ?? def.depth; else delete op.depth;
  const L = edgeAt(polyOf(model, op.room), op.edge).L;
  op.w = r3(clamp(op.w, 0.1, L));
  op.t = r3(clamp(op.t, 0, Math.max(0, L - op.w)));
  if (op.leaves) {
    // dos hojas: la primera (inicio del borde) manda; la otra completa el ancho
    const a = r3(clamp(op.leaves[0], 0.05, Math.max(0.05, op.w - 0.05)));
    op.leaves = [a, r3(op.w - a)];
  }
  return model;
}

// ── Empotrados (closet, muebles fijos)
export function addFixture(model0, roomId, edge, type) {
  const model = clone(model0);
  const def = FIXTURE_TYPES[type];
  const e = edgeAt(polyOf(model, roomId), edge);
  const w = r3(Math.min(def.w, Math.max(0.1, e.L)));
  const t = r3(Math.max(0, (e.L - w) / 2));
  const depth = def.depth === 'across' ? acrossDepth(model, roomId, add(e.a, mul(e.u, t + w / 2)), e.nIn) : def.depth;
  const fx = { id: newId(model, 'fx'), type, room: roomId, edge, t, w, depth, z0: def.z0, z1: def.z1 };
  model.fixtures = [...(model.fixtures || []), fx];
  return { model, id: fx.id };
}

// Distancia desde un punto del borde hasta la pared de enfrente del mismo ambiente
export function acrossDepth(model, roomId, P, nIn) {
  const poly = polyOf(model, roomId);
  const o = add(P, mul(nIn, 0.002));
  let best = Infinity;
  for (let j = 0; j < poly.length; j++) {
    const t = raySeg(o, nIn, poly[j], poly[(j + 1) % poly.length]);
    if (t !== null && t > 0.01 && t < best) best = t;
  }
  return best === Infinity ? 1 : r3(best + 0.002);
}

export function updateFixture(model0, id, patch) {
  const model = clone(model0);
  const fx = (model.fixtures || []).find((f) => f.id === id);
  if (!fx) return model0;
  Object.assign(fx, patch);
  const L = edgeAt(polyOf(model, fx.room), fx.edge).L;
  fx.w = r3(clamp(fx.w, 0.1, L));
  fx.t = r3(clamp(fx.t, 0, Math.max(0, L - fx.w)));
  fx.depth = r3(clamp(fx.depth, 0.05, 12));
  fx.z0 = r3(Math.max(0, fx.z0 || 0));
  if (fx.z1 !== null) fx.z1 = r3(Math.max(fx.z0 + 0.02, fx.z1));
  return model;
}

export function deleteFixture(model0, id) {
  const model = clone(model0);
  model.fixtures = (model.fixtures || []).filter((f) => f.id !== id);
  return model;
}

// Altura piso-techo
export function setCeiling(model0, h) {
  const model = clone(model0);
  model.height = r3(clamp(h, 2, 6));
  return model;
}

export function deleteOpening(model0, id) {
  const model = clone(model0);
  model.openings = model.openings.filter((o) => o.id !== id);
  return model;
}

// Muro bajo el puntero: el borde de ambiente más cercano cuyo lado exterior contiene el punto
export function pickWall(model, p) {
  let best = null;
  for (const r of model.rooms) {
    for (let j = 0; j < r.poly.length; j++) {
      const e = edgeAt(r.poly, j);
      if (e.L < 0.02) continue;
      const s = dot(sub(p, e.a), e.u);
      const d = -dot(sub(p, e.a), e.nIn);
      if (s < -0.03 || s > e.L + 0.03 || d < -0.01 || d > 0.6) continue;
      if (!best || d < best.d) best = { room: r.id, edge: j, d };
    }
  }
  return best;
}

// Áreas
export function usefulArea(model) {
  return model.rooms.filter((r) => r.zone !== 'ajeno').reduce((s, r) => s + polyArea(r.poly), 0);
}
export function builtArea(model) {
  return polyArea(model.footprint) - model.rooms.filter((r) => r.zone === 'ajeno').reduce((s, r) => s + polyArea(r.poly), 0);
}
