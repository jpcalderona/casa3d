// Plano 2D editable en SVG (corte a 1.20 m de altura). Solo la casa: muros, vanos y ambientes.
//
// - Clic en un ambiente: lo selecciona (bordes y esquinas quedan con agarraderas).
// - Arrastrar un borde o directamente una pared: la mueve (según el modo elegido en el panel).
// - Arrastrar una esquina: la mueve libremente (imanta a las líneas de otros muros; Alt = sin imán).
// - Arrastrar una puerta o ventana: la desliza a lo largo de su pared.
// - Rueda: zoom · arrastrar el fondo: mover la vista · doble clic: encuadrar.
import { zoneColors, OPENING_TYPES, FIXTURE_TYPES } from './house.js';
import * as M from './plan-model.js';

const S = 100; // unidades SVG por metro
const CUT = 1.2; // altura del plano de corte
const NS = 'http://www.w3.org/2000/svg';

const X = (x) => +(x * S).toFixed(1);
const Y = (y) => +(-y * S).toFixed(1);
const P = (p) => `${X(p[0])},${Y(p[1])}`;
const pathOf = (poly) => `M${poly.map(P).join('L')}Z`;
const fmt = (n) => n.toFixed(2);
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const ln = (a, b, cls, extra = '') => `<line x1="${X(a[0])}" y1="${Y(a[1])}" x2="${X(b[0])}" y2="${Y(b[1])}" class="${cls}"${extra}/>`;

export function roomFill(r) {
  if (r.zone === 'ajeno') return 'url(#hatch-ajeno)';
  if (r.zone === 'exterior') return 'url(#hatch)';
  return zoneColors[r.zone] || '#eee';
}

export function createPlan(container, api) {
  container.insertAdjacentHTML('beforeend', `
    <svg class="plan-svg" xmlns="${NS}" role="img" aria-label="Plano 2D de la casa">
      <defs>
        <pattern id="hatch" width="14" height="14" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
          <rect width="14" height="14" fill="#f3f6f8"/><line x1="0" y1="0" x2="0" y2="14" stroke="#cdd6dd" stroke-width="2"/>
        </pattern>
        <pattern id="hatch-ajeno" width="10" height="10" patternUnits="userSpaceOnUse" patternTransform="rotate(-45)">
          <rect width="10" height="10" fill="#ebe8e4"/><line x1="0" y1="0" x2="0" y2="10" stroke="#cfc8bf" stroke-width="1.5"/>
        </pattern>
        <marker id="tick" viewBox="0 0 10 10" refX="5" refY="5" markerWidth="9" markerHeight="9" orient="auto">
          <path d="M2,8 L8,2" stroke="#6b625a" stroke-width="1.4"/>
        </marker>
      </defs>
      <g class="g-base"></g><g class="g-rooms"></g><g class="g-fix"></g><g class="g-walls"></g><g class="g-open"></g>
      <g class="g-labels labels"></g><g class="g-dims dims"></g><g class="g-sel"></g>
    </svg>
    <div class="plan-tip" hidden></div>`);
  const svg = container.querySelector('svg.plan-svg');
  const tip = container.querySelector('.plan-tip');
  const G = {};
  for (const k of ['base', 'rooms', 'fix', 'walls', 'open', 'labels', 'dims', 'sel']) G[k] = svg.querySelector(`.g-${k}`);

  let model = null;
  let sel = null;
  let vb0 = null;
  let vb = null;
  let drag = null;
  let overlay = {}; // extras de dibujo durante un arrastre (bordes que se mueven, guía de imán)

  const applyVB = () => svg.setAttribute('viewBox', `${vb.x} ${vb.y} ${vb.w} ${vb.h}`);

  // ── Conversión de coordenadas
  function toPlan(e) {
    const pt = new DOMPoint(e.clientX, e.clientY).matrixTransform(svg.getScreenCTM().inverse());
    return [pt.x / S, -pt.y / S];
  }
  // unidades SVG por píxel de pantalla
  function upx() {
    const ctm = svg.getScreenCTM();
    return ctm && ctm.a ? 1 / ctm.a : vb.w / Math.max(1, svg.clientWidth);
  }
  const mpx = () => upx() / S; // metros por píxel

  // ── Encuadre
  function fit() {
    const b = M.bbox([model.footprint, ...model.rooms.map((r) => r.poly)]);
    const x0 = b.minX - 1.45, x1 = b.maxX + 0.95, y0 = b.minY - 2.1, y1 = b.maxY + 1.3;
    vb0 = { x: X(x0), y: Y(y1), w: X(x1 - x0), h: X(y1 - y0) };
    vb = { ...vb0 };
    applyVB();
  }

  // ── Dibujo
  function draw() {
    const m = drag?.tmp || model;
    G.base.innerHTML = `<path d="${pathOf(m.footprint)}" fill="#fff"/>`;
    G.rooms.innerHTML = m.rooms.map((r) => roomSVG(r, sel)).join('');
    G.fix.innerHTML = (m.fixtures || []).map((f) => fixtureSVG(m, f, sel?.type === 'fixture' && sel.fixture === f.id)).join('');
    G.walls.innerHTML = `<path class="wall" fill-rule="evenodd" d="${pathOf(m.footprint)}${m.rooms.map((r) => pathOf(r.poly)).join('')}"/>`;
    G.open.innerHTML = m.openings.map((o) => openingSVG(m, o, sel?.type === 'opening' && sel.opening === o.id)).join('');
    G.labels.innerHTML = m.rooms.map(labelSVG).join('');
    G.dims.innerHTML = dimsSVG(m);
    G.sel.innerHTML = selSVG(m);
  }

  function selSVG(m) {
    if (!sel) return '';
    const k = upx();
    let out = '';
    if (overlay.snap !== undefined) {
      const o = M.mul(overlay.snapM, overlay.snap);
      out += ln(M.add(o, M.mul(overlay.snapU, -60)), M.add(o, M.mul(overlay.snapU, 60)), 'snap-guide');
    }
    if (overlay.snapX !== undefined) out += ln([overlay.snapX, -60], [overlay.snapX, 60], 'snap-guide');
    if (overlay.snapY !== undefined) out += ln([-60, overlay.snapY], [60, overlay.snapY], 'snap-guide');
    for (const [a, b] of overlay.moving || []) out += ln(a, b, 'moving-seg');

    const room = m.rooms.find((r) => r.id === sel.room);
    if (sel.type === 'opening') {
      const op = m.openings.find((o) => o.id === sel.opening);
      const gm = op && M.openingGeom(m, op);
      if (gm) out += `<path class="sel-op" d="${pathOf(opQuad(gm, op))}"/>`;
      return out;
    }
    if (sel.type === 'fixture') {
      const fx = (m.fixtures || []).find((f) => f.id === sel.fixture);
      const g = fx && M.fixtureGeom(m, fx);
      if (g) out += `<path class="sel-op" d="${pathOf(g.quad)}"/>`;
      return out;
    }
    if (!room) return out;
    out += `<path class="sel-outline" d="${pathOf(room.poly)}"/>`;
    room.poly.forEach((_, j) => {
      const e = M.edgeAt(room.poly, j);
      if (e.L < 0.02) return;
      const side = M.sideOf(e.nIn);
      const cur = side === 's' || side === 'n' ? 'ns-resize' : side === 'w' || side === 'e' ? 'ew-resize' : 'move';
      const act = sel.type === 'edge' && sel.edge === j ? ' active' : '';
      out += ln(e.a, e.b, `h-edge${act}`, ` data-edge="${j}" data-side="${side}" style="cursor:${cur}"`);
      const mid = M.add(e.a, M.mul(e.u, e.L / 2));
      const ang = (Math.atan2(-e.u[1], e.u[0]) * 180) / Math.PI;
      const gw = Math.min(22 * k, (e.L * S) * 0.6);
      out += `<rect class="h-grip${act}" data-edge="${j}" data-side="${side}" style="cursor:${cur}" x="${-gw / 2}" y="${-4.5 * k}" width="${gw}" height="${9 * k}" rx="${4.5 * k}" transform="translate(${X(mid[0])},${Y(mid[1])}) rotate(${ang.toFixed(2)})"/>`;
    });
    room.poly.forEach((p, v) => {
      const act = sel.type === 'vertex' && sel.vertex === v ? ' active' : '';
      out += `<rect class="h-vert${act}" data-vertex="${v}" x="${X(p[0]) - 5.5 * k}" y="${Y(p[1]) - 5.5 * k}" width="${11 * k}" height="${11 * k}"/>`;
    });
    return out;
  }

  // ── Interacción
  const TH = 4; // píxeles antes de considerar que es un arrastre

  svg.addEventListener('wheel', (e) => {
    e.preventDefault();
    const pt = new DOMPoint(e.clientX, e.clientY).matrixTransform(svg.getScreenCTM().inverse());
    const k = e.deltaY > 0 ? 1.12 : 1 / 1.12;
    const nw = Math.min(vb0.w * 2.5, Math.max(vb0.w / 12, vb.w * k));
    const f = nw / vb.w;
    vb = { x: pt.x - (pt.x - vb.x) * f, y: pt.y - (pt.y - vb.y) * f, w: vb.w * f, h: vb.h * f };
    applyVB();
    G.sel.innerHTML = selSVG(drag?.tmp || model);
  }, { passive: false });

  svg.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || !model) return;
    const t = e.target;
    const p = toPlan(e);
    const base = { x: e.clientX, y: e.clientY, p0: p, moved: false };
    if (t.dataset.edge !== undefined) {
      const room = sel.room;
      const edge = +t.dataset.edge;
      startEdge({ ...base, room, edge });
      api.select({ type: 'edge', room, edge });
    } else if (t.dataset.vertex !== undefined) {
      const vertex = +t.dataset.vertex;
      drag = { ...base, kind: 'vertex', room: sel.room, vertex };
      api.select({ type: 'vertex', room: sel.room, vertex });
    } else if (t.dataset.op !== undefined) {
      const op = model.openings.find((o) => o.id === t.dataset.op);
      drag = { ...base, kind: 'opening', op, gm: M.openingGeom(model, op), pending: true };
    } else if (t.dataset.fx !== undefined) {
      const fx = model.fixtures.find((f) => f.id === t.dataset.fx);
      drag = { ...base, kind: 'fixture', fx, gm: M.fixtureGeom(model, fx), pending: true };
    } else if (t.classList.contains('wall')) {
      const pick = M.pickWall(model, p);
      drag = { ...base, kind: pick ? 'wall' : 'pan', pick, vb: { ...vb } };
    } else {
      const roomEl = t.closest('[data-room]');
      drag = { ...base, kind: 'pan', room: roomEl?.dataset.room, vb: { ...vb } };
    }
    e.preventDefault();
  });

  function startEdge(d) {
    const prep = M.prepareEdgeMove(model, d.room, d.edge, api.mode());
    drag = { ...d, kind: 'edge', prep, delta: 0 };
  }

  window.addEventListener('pointermove', (e) => {
    if (!drag) return;
    const dist = Math.hypot(e.clientX - drag.x, e.clientY - drag.y);
    if (!drag.moved && dist < TH) return;
    drag.moved = true;
    const p = toPlan(e);
    const alt = e.altKey;

    if (drag.kind === 'pan') {
      const r = svg.getBoundingClientRect();
      const s = Math.max(drag.vb.w / r.width, drag.vb.h / r.height);
      vb = { ...drag.vb, x: drag.vb.x - (e.clientX - drag.x) * s, y: drag.vb.y - (e.clientY - drag.y) * s };
      applyVB();
      return;
    }
    if (drag.kind === 'wall') {
      // arrastrar una pared sin haber seleccionado antes el ambiente
      const { room, edge } = drag.pick;
      startEdge({ ...drag, room, edge, moved: true });
      api.select({ type: 'edge', room, edge });
    }
    if (drag.kind === 'edge') {
      const { prep } = drag;
      let delta = M.dot(M.sub(p, drag.p0), prep.m);
      overlay = {};
      if (!alt) {
        const target = prep.line0 + delta;
        const tol = 7 * mpx();
        let best = null;
        for (const s of prep.snapLines) {
          const dd = Math.abs(s - target);
          if (dd < tol && (!best || dd < best.d)) best = { s, d: dd };
        }
        if (best) {
          delta = best.s - prep.line0;
          overlay = { snap: best.s, snapM: prep.m, snapU: prep.u };
        } else delta = Math.round(delta * 100) / 100;
      }
      const res = M.applyEdgeMove(prep, delta);
      drag.tmp = res.model;
      drag.delta = res.delta;
      overlay.moving = M.movingSegments(res.model, prep);
      draw();
      const r = drag.tmp.rooms.find((x) => x.id === drag.room);
      const d = M.roomDims(r.poly);
      showTip(e, `${drag.delta >= 0 ? '+' : '−'}${Math.abs(drag.delta * 100).toFixed(0)} cm · ${esc(r.name)}: ${fmt(d.w)} × ${fmt(d.d)} m`);
      return;
    }
    if (drag.kind === 'vertex') {
      let q = p;
      overlay = {};
      if (!alt) {
        const tol = 7 * mpx();
        let bx = null, by = null;
        for (const [ref, poly] of M.allPolys(model)) {
          poly.forEach((v, k) => {
            if (ref === drag.room && k === drag.vertex) return;
            const dx = Math.abs(v[0] - p[0]), dy = Math.abs(v[1] - p[1]);
            if (dx < tol && (!bx || dx < bx.d)) bx = { v: v[0], d: dx };
            if (dy < tol && (!by || dy < by.d)) by = { v: v[1], d: dy };
          });
        }
        q = [bx ? bx.v : Math.round(p[0] * 100) / 100, by ? by.v : Math.round(p[1] * 100) / 100];
        if (bx) overlay.snapX = bx.v;
        if (by) overlay.snapY = by.v;
      }
      drag.q = M.rp(q);
      drag.tmp = M.moveVertex(model, drag.room, drag.vertex, drag.q);
      draw();
      showTip(e, `x ${fmt(drag.q[0])} · y ${fmt(drag.q[1])} m`);
      return;
    }
    if (drag.kind === 'opening') {
      if (drag.pending) {
        drag.pending = false;
        api.select({ type: 'opening', opening: drag.op.id, room: drag.op.room });
      }
      const { gm, op } = drag;
      let t = op.t + M.dot(M.sub(p, drag.p0), gm.u);
      if (!alt) t = Math.round(t * 100) / 100;
      t = M.clamp(t, 0, Math.max(0, gm.e.L - op.w));
      drag.tmp = M.updateOpening(model, op.id, { t });
      draw();
      showTip(e, `${fmt(t)} m · ${fmt(gm.e.L - op.w - t)} m hasta las esquinas`);
    }
    if (drag.kind === 'fixture') {
      if (drag.pending) {
        drag.pending = false;
        api.select({ type: 'fixture', fixture: drag.fx.id, room: drag.fx.room });
      }
      const { gm, fx } = drag;
      let t = fx.t + M.dot(M.sub(p, drag.p0), gm.u);
      if (!alt) t = Math.round(t * 100) / 100;
      t = M.clamp(t, 0, Math.max(0, gm.e.L - fx.w));
      drag.tmp = M.updateFixture(model, fx.id, { t });
      draw();
      showTip(e, `${fmt(t)} m · ${fmt(gm.e.L - fx.w - t)} m hasta las esquinas`);
    }
  });

  window.addEventListener('pointerup', () => {
    if (!drag) return;
    const d = drag;
    drag = null;
    overlay = {};
    tip.hidden = true;
    if (!d.moved) {
      // clic simple
      if (d.kind === 'pan') api.select(d.room ? { type: 'room', room: d.room } : null);
      else if (d.kind === 'wall') api.select({ type: 'edge', room: d.pick.room, edge: d.pick.edge });
      else if (d.kind === 'opening') api.select({ type: 'opening', opening: d.op.id, room: d.op.room });
      else if (d.kind === 'fixture') api.select({ type: 'fixture', fixture: d.fx.id, room: d.fx.room });
      else draw();
      return;
    }
    if (d.kind === 'edge' && d.tmp && Math.abs(d.delta) > 1e-6) {
      const Q = M.polyOf(d.tmp, d.room);
      const a = Q[d.edge], b = Q[(d.edge + 1) % Q.length];
      const final = M.finalize(d.tmp);
      api.commit(final, { type: 'edge', room: d.room, edge: M.matchEdge(final, d.room, a, b) });
    } else if (d.kind === 'vertex' && d.tmp) {
      const final = M.finalize(d.tmp);
      const Q = M.polyOf(final, d.room);
      let best = -1, bd = Infinity;
      Q.forEach((v, k) => { const dd = M.dist(v, d.q); if (dd < bd) { bd = dd; best = k; } });
      api.commit(final, bd < 0.005 ? { type: 'vertex', room: d.room, vertex: best } : { type: 'room', room: d.room });
    } else if (d.kind === 'opening' && d.tmp) {
      api.commit(M.finalize(d.tmp), { type: 'opening', opening: d.op.id, room: d.op.room });
    } else if (d.kind === 'fixture' && d.tmp) {
      api.commit(M.finalize(d.tmp), { type: 'fixture', fixture: d.fx.id, room: d.fx.room });
    } else draw();
  });

  svg.addEventListener('dblclick', (e) => {
    if (e.target === svg || e.target.closest('.g-base, .g-dims')) { vb = { ...vb0 }; applyVB(); draw(); }
  });

  function showTip(e, html) {
    const r = container.getBoundingClientRect();
    tip.innerHTML = html;
    tip.hidden = false;
    tip.style.left = `${e.clientX - r.left + 16}px`;
    tip.style.top = `${e.clientY - r.top + 18}px`;
  }

  return {
    svg,
    render(m, s, { refit = false } = {}) {
      const first = !model;
      model = m;
      sel = s;
      if (first || refit) fit();
      draw();
    },
    reset() { vb = { ...vb0 }; applyVB(); draw(); },
    zoom(k) {
      const cx = vb.x + vb.w / 2, cy = vb.y + vb.h / 2;
      vb = { x: cx - (vb.w * k) / 2, y: cy - (vb.h * k) / 2, w: vb.w * k, h: vb.h * k };
      applyVB();
      draw();
    },
    // centro de la vista, en metros (para crear ambientes nuevos)
    center() { return [(vb.x + vb.w / 2) / S, -(vb.y + vb.h / 2) / S]; },
    highlight(id) {
      for (const g of G.rooms.querySelectorAll('[data-room]')) g.classList.toggle('hl', g.dataset.room === id);
    },
  };
}

// ── Ambientes
function roomSVG(r, sel) {
  const d = M.roomDims(r.poly);
  const ajeno = r.zone === 'ajeno';
  const title = ajeno
    ? `${r.name} (no es parte de la casa)`
    : `${r.name} — ${fmt(d.w)} × ${fmt(d.d)} m · ${M.polyArea(r.poly).toFixed(2)} m²`;
  const cls = `room${ajeno ? ' ajeno' : ''}${sel?.room === r.id && sel.type !== 'opening' ? ' sel' : ''}`;
  return `<g class="${cls}" data-room="${esc(r.id)}"><path class="room-fill" d="${pathOf(r.poly)}" fill="${roomFill(r)}"/><title>${esc(title)}</title></g>`;
}

// Punto para la etiqueta: el centroide, o un punto más holgado si el ambiente es irregular
function labelPoint(poly) {
  const room = (p) => {
    if (!M.pointInPoly(p, poly)) return -1;
    let mn = Infinity;
    for (let j = 0; j < poly.length; j++) {
      const e = M.edgeAt(poly, j);
      const s = M.clamp(M.dot(M.sub(p, e.a), e.u), 0, e.L);
      mn = Math.min(mn, M.dist(p, M.add(e.a, M.mul(e.u, s))));
    }
    return mn;
  };
  let best = M.centroid(poly);
  let bd = room(best);
  const b = M.bbox([poly]);
  for (let i = 1; i < 12; i++) {
    for (let j = 1; j < 12; j++) {
      const p = [b.minX + (b.w * i) / 12, b.minY + (b.h * j) / 12];
      const dd = room(p);
      if (dd > Math.max(bd * 1.3, bd + 0.05)) { best = p; bd = dd; }
    }
  }
  return best;
}

function labelSVG(r) {
  const d = M.roomDims(r.poly);
  const area = M.polyArea(r.poly);
  const [cx, cy] = labelPoint(r.poly);
  const ajeno = r.zone === 'ajeno';
  const vertical = d.w < 1.6 && d.d > d.w * 1.6;
  const small = ajeno || r.mini || Math.min(d.w, d.d) < 1.2;
  const along = vertical ? d.d : d.w;
  const sp = r.name.indexOf(' ');
  const lines = r.lines || (!small && r.name.length > 12 && along < 3 && sp > 0
    ? [r.name.slice(0, sp), r.name.slice(sp + 1)] : [r.name]);
  const isReal = Array.isArray(r.real) && Math.abs(d.w - r.real[0]) < 0.005 && Math.abs(d.d - r.real[1]) < 0.005;
  let s = `<g class="room-label${ajeno ? ' ajeno' : ''}" transform="translate(${X(cx)},${Y(cy)})${vertical ? ' rotate(-90)' : ''}">`;
  if (small) {
    const withArea = !ajeno && !r.mini;
    s += `<text class="rl-name small" y="${withArea ? -5 : 6}">${esc(r.name)}</text>`;
    if (withArea) s += `<text class="rl-area small" y="17">${area.toFixed(1)} m²</text>`;
    return `${s}</g>`;
  }
  let y = -14 - (lines.length - 1) * 16;
  for (const t of lines) { s += `<text class="rl-name" y="${y}">${esc(t)}</text>`; y += 32; }
  s += `<text class="rl-area" y="${y - 4}">${area.toFixed(1)} m²</text>`;
  s += `<text class="rl-dims${isReal ? ' real' : ''}" y="${y + 20}">${fmt(d.w)} × ${fmt(d.d)}${isReal ? ' (real)' : ''}</text>`;
  return `${s}</g>`;
}

// ── Vanos en planta
function opQuad(gm, op) {
  const hd = Math.max(gm.d, 0.2);
  const k0 = gm.d < 0.2 ? (gm.d - 0.2) / 2 : 0;
  const at = (p, k) => M.add(p, M.mul(gm.m, k));
  return [at(gm.P0, k0), at(gm.P1, k0), at(gm.P1, k0 + hd), at(gm.P0, k0 + hd)];
}

function openingSVG(m, op, selected) {
  const gm = M.openingGeom(m, op);
  if (!gm) return '';
  const { P0, P1, u, nIn, d } = gm;
  const out = gm.m;
  const at = (p, k) => M.add(p, M.mul(out, k));
  const quad = (k0, k1) => [at(P0, k0), at(P1, k0), at(P1, k1), at(P0, k1)];
  const cuts = op.sill <= CUT && M.headOf(m, op) > CUT;
  let s = '';
  if (OPENING_TYPES[op.type]?.window) {
    if (!cuts) {
      // ventana alta: sobre el plano de corte, se dibuja en proyección
      s += ln(at(P0, -0.04), at(P1, -0.04), 'proj-line') + ln(at(P0, d + 0.04), at(P1, d + 0.04), 'proj-line');
    } else {
      s += `<path class="win-frame" d="${pathOf(quad(0, d))}"/>`;
      s += ln(at(P0, d / 2 - 0.03), at(P1, d / 2 - 0.03), 'win-glass') + ln(at(P0, d / 2 + 0.03), at(P1, d / 2 + 0.03), 'win-glass');
    }
  } else if (op.type === 'niche') {
    const dep = Math.min(op.depth ?? 0.12, Math.max(d - 0.03, 0.02));
    if (cuts) s += `<path class="niche-cut" d="${pathOf(quad(0, dep))}"/>`;
    else s += ln(at(P0, dep), at(P1, dep), 'proj-line') + ln(P0, at(P0, dep), 'proj-line') + ln(P1, at(P1, dep), 'proj-line');
  } else if (op.type === 'opening') {
    s += `<path class="gap" d="${pathOf(quad(0, d))}"/>`;
    s += ln(P0, P1, 'proj-line') + ln(at(P0, d), at(P1, d), 'proj-line');
  } else {
    // Puertas: hoja(s) abierta(s) a 90° + arco de giro. Dos hojas: una en cada jamba, con su propio ancho.
    s += `<path class="gap" d="${pathOf(quad(0, d))}"/>`;
    const outward = op.swing === 'out';
    const cls = op.type === 'glassdoor' ? 'door-leaf glass' : op.type === 'irondoor' ? 'door-leaf iron' : 'door-leaf';
    const leaf = (atStart, w) => {
      const H = M.add(atStart ? P0 : P1, M.mul(out, outward ? d : 0));
      const E = M.add(H, M.mul(outward ? out : nIn, w));
      const F = M.add(H, M.mul(u, atStart ? w : -w));
      const [hx, hy, ex, ey, fx, fy] = [X(H[0]), Y(H[1]), X(E[0]), Y(E[1]), X(F[0]), Y(F[1])];
      const cr = (ex - hx) * (fy - hy) - (ey - hy) * (fx - hx);
      return `<line x1="${hx}" y1="${hy}" x2="${ex}" y2="${ey}" class="${cls}"/>`
        + `<path d="M${ex},${ey} A${X(w)},${X(w)} 0 0 ${cr > 0 ? 1 : 0} ${fx},${fy}" class="door-arc"/>`;
    };
    if (Array.isArray(op.leaves) && op.leaves.length === 2) s += leaf(true, op.leaves[0]) + leaf(false, op.leaves[1]);
    else s += leaf(op.hinge !== 'end', op.w);
    s += ln(P0, P1, 'threshold') + ln(at(P0, d), at(P1, d), 'threshold');
  }
  const label = OPENING_TYPES[op.type]?.label ?? op.type;
  const extra = op.leaves ? ` (2 hojas: ${fmt(op.leaves[0])} + ${fmt(op.leaves[1])})` : '';
  const top = op.glassTop ? ' · vidrio encima hasta el techo' : '';
  s += `<path class="op-hit${selected ? ' sel' : ''}" data-op="${esc(op.id)}" d="${pathOf(opQuad(gm, op))}"><title>${esc(label)} · ${fmt(op.w)} m${extra}${top}</title></path>`;
  return `<g class="op">${s}</g>`;
}

// ── Empotrados en planta: closet con su cruz y la línea de puertas; muebles altos en proyección (punteados)
function fixtureSVG(m, f, selected) {
  const g = M.fixtureGeom(m, f);
  if (!g) return '';
  const def = FIXTURE_TYPES[f.type] || { label: f.type, short: f.type };
  const { quad, nIn, u } = g;
  const above = f.z0 > CUT; // sobre el plano de corte (mueble alto, muro colgante): solo su proyección
  let s = `<path class="fx-body ${f.type}${above ? ' above' : ''}" d="${pathOf(quad)}"/>`;  if (f.type === 'closet') {
    s += ln(quad[0], quad[2], 'fx-x') + ln(quad[1], quad[3], 'fx-x');
    const k = Math.min(0.05, f.depth / 5);
    s += ln(M.add(quad[3], M.mul(nIn, -k)), M.add(quad[2], M.mul(nIn, -k)), 'fx-door');
  } else if (!above) {
    s += ln(quad[0], quad[2], 'fx-x');
  }
  // nombre a lo largo del lado más largo
  const c = M.mul(M.add(quad[0], quad[2]), 0.5);
  const along = f.w >= f.depth ? u : nIn;
  let ang = (Math.atan2(-along[1], along[0]) * 180) / Math.PI;
  if (ang > 90) ang -= 180;
  if (ang < -90) ang += 180;
  const [lng, shrt] = [Math.max(f.w, f.depth), Math.min(f.w, f.depth)];
  if (lng >= 0.6 && shrt >= 0.12) {
    const small = shrt < 0.25 ? ' small' : '';
    s += `<text class="fx-label${small}" transform="translate(${X(c[0])},${Y(c[1])}) rotate(${ang.toFixed(1)})" y="${small ? 4 : 6}">${esc(def.short)}</text>`;
  }
  const z1 = f.z1 === null ? 'hasta el techo' : `hasta ${fmt(f.z1)} m`;
  s += `<path class="fx-hit${selected ? ' sel' : ''}" data-fx="${esc(f.id)}" d="${pathOf(quad)}"><title>${esc(def.label)} · ${fmt(f.w)} × ${fmt(f.depth)} m · ${z1}</title></path>`;
  return `<g class="fx">${s}</g>`;
}

// ── Cotas automáticas: ambientes que dan a cada lado del contorno + medidas totales
function dimsSVG(m) {
  const fp = m.footprint;
  const b = M.bbox([fp]);
  const chains = { s: [], n: [], w: [], e: [] };
  // línea de fachada/medianera principal de cada lado: el borde más largo del contorno que mira hacia ese lado
  const outer = { s: b.minY, n: b.maxY, w: b.minX, e: b.maxX };
  const opp = { s: 'n', n: 's', w: 'e', e: 'w' }; // el contorno es horario: su normal "interior" apunta afuera
  for (const side of Object.keys(outer)) {
    let best = 0;
    fp.forEach((_, j) => {
      const e = M.edgeAt(fp, j);
      if (M.sideOf(e.nIn) === opp[side] && e.L > best) {
        best = e.L;
        outer[side] = side === 's' || side === 'n' ? e.a[1] : e.a[0];
      }
    });
  }
  for (const r of m.rooms) {
    r.poly.forEach((_, j) => {
      const e = M.edgeAt(r.poly, j);
      const side = M.sideOf(e.nIn);
      if (side === 'diag' || e.L < 0.3) return;
      // solo ambientes que dan al borde exterior de ese lado (no la entrada, que sobresale)
      const k0 = side === 's' || side === 'n' ? 1 : 0;
      const onOuter = M.facingEdges(m, r.id, j).some((f) =>
        f.ref === M.FOOT && Math.abs(M.edgeAt(fp, f.edge).a[k0] - outer[side]) < 0.3);
      if (!onOuter) return;
      const k = side === 's' || side === 'n' ? 0 : 1;
      chains[side].push([Math.min(e.a[k], e.b[k]), Math.max(e.a[k], e.b[k])]);
    });
  }
  for (const k of Object.keys(chains)) {
    const ivs = chains[k].sort((p, q) => q[1] - q[0] - (p[1] - p[0]));
    const chosen = [];
    for (const iv of ivs) if (chosen.every((c) => iv[1] <= c[0] + 0.01 || iv[0] >= c[1] - 0.01)) chosen.push(iv);
    chains[k] = chosen;
  }
  let s = '';
  const yF = b.minY - 0.7, yFT = b.minY - 1.3, yB = b.maxY + 0.4;
  const xL = b.minX - 0.45, xLT = b.minX - 1.05, xR = b.maxX + 0.45;
  for (const [a, c] of chains.s) s += dimH(a, c, yF);
  for (const [a, c] of chains.n) s += dimH(a, c, yB);
  for (const [a, c] of chains.w) s += dimV(a, c, xL);
  for (const [a, c] of chains.e) s += dimV(a, c, xR);
  s += dimH(b.minX, b.maxX, yFT);
  // fondo total: el muro más largo del lado izquierdo del contorno
  let lo = b.minY, hi = b.maxY, best = 0;
  fp.forEach((_, j) => {
    const e = M.edgeAt(fp, j);
    if (Math.abs(e.a[0] - b.minX) < 1e-6 && Math.abs(e.b[0] - b.minX) < 1e-6 && e.L > best) {
      best = e.L; lo = Math.min(e.a[1], e.b[1]); hi = Math.max(e.a[1], e.b[1]);
    }
  });
  s += dimV(lo, hi, xLT);
  // barra de escala
  s += `<g class="scalebar" transform="translate(${X(b.minX - 1.2)},${Y(b.maxY + 0.95)})">`;
  for (let i = 0; i < 4; i++) s += `<rect x="${X(i * 0.5)}" y="0" width="${X(0.5)}" height="10" fill="${i % 2 ? '#fff' : '#3a332c'}" stroke="#3a332c" stroke-width="1"/>`;
  s += `<text x="0" y="-7" class="sb-text" text-anchor="middle">0</text><text x="${X(2)}" y="-7" class="sb-text" text-anchor="middle">2 m</text></g>`;
  return s;
}

function dimH(x1, x2, y) {
  return `<line x1="${X(x1)}" y1="${Y(y)}" x2="${X(x2)}" y2="${Y(y)}" class="dim" marker-start="url(#tick)" marker-end="url(#tick)"/>`
    + `<line x1="${X(x1)}" y1="${Y(y) - 10}" x2="${X(x1)}" y2="${Y(y) + 10}" class="dim-ext"/>`
    + `<line x1="${X(x2)}" y1="${Y(y) - 10}" x2="${X(x2)}" y2="${Y(y) + 10}" class="dim-ext"/>`
    + `<text x="${X((x1 + x2) / 2)}" y="${Y(y) - 8}" class="dim-text" text-anchor="middle">${fmt(x2 - x1)}</text>`;
}
function dimV(y1, y2, x) {
  const cx = X(x) - 8, cy = Y((y1 + y2) / 2);
  return `<line x1="${X(x)}" y1="${Y(y1)}" x2="${X(x)}" y2="${Y(y2)}" class="dim" marker-start="url(#tick)" marker-end="url(#tick)"/>`
    + `<line x1="${X(x) - 10}" y1="${Y(y1)}" x2="${X(x) + 10}" y2="${Y(y1)}" class="dim-ext"/>`
    + `<line x1="${X(x) - 10}" y1="${Y(y2)}" x2="${X(x) + 10}" y2="${Y(y2)}" class="dim-ext"/>`
    + `<text x="${cx}" y="${cy}" class="dim-text" text-anchor="middle" transform="rotate(-90 ${cx} ${cy})">${fmt(y2 - y1)}</text>`;
}
