// Modelo 3D (Three.js) generado a partir del plano editable (data/plano.json). Solo la casa: muros, vanos,
// puertas, ventanas, pisos, techos y empotrados; los muebles se agregarán uno por uno más adelante.
//
// Planta (x, y) → mundo (x, altura, -y): mirando desde la calle, la izquierda de la casa queda a la izquierda.
//
// Los muros se arman sin operaciones booleanas: cada cara (la de cada ambiente y la exterior del contorno) es una
// grilla de rectángulos que deja libres los vanos; arriba va una tapa (contorno menos ambientes) y cada vano lleva
// sus derrames (jambas, alféizar, dintel). Así cualquier forma de planta queda cerrada.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { CSS2DRenderer, CSS2DObject } from 'three/addons/renderers/CSS2DRenderer.js';
import { OPENING_TYPES, ZONE_FLOORS, POLY_H } from './house.js';
import * as M from './plan-model.js';
import { makeTextures } from './textures.js';

const V = (p, z = 0) => new THREE.Vector3(p[0], z, -p[1]); // planta → mundo
const N2 = (n) => new THREE.Vector3(n[0], 0, -n[1]); // normal horizontal de planta → mundo
const UP = new THREE.Vector3(0, 1, 0);
const DOWN = new THREE.Vector3(0, -1, 0);
const BASEBOARD = 0.08; // contrazócalo de los ambientes sin enchape
const PLINTH = 0.5; // zócalo de la fachada
const ROOF_T = 0.12; // espesor de la losa del techo
const CORNICE_H = 0.13; // alto de la cornisa de yeso

// Acumulador de triángulos por material (una malla por material)
class Acc {
  constructor() { this.p = []; this.n = []; this.uv = []; }
  tri(a, b, c, want, uvs = [[0, 0], [0, 0], [0, 0]]) {
    const n = new THREE.Vector3().subVectors(b, a).cross(new THREE.Vector3().subVectors(c, a));
    if (n.lengthSq() < 1e-14) return;
    let P = [a, b, c], U = uvs;
    if (n.dot(want) < 0) { P = [a, c, b]; U = [uvs[0], uvs[2], uvs[1]]; }
    const w = want.clone().normalize();
    for (let i = 0; i < 3; i++) {
      this.p.push(P[i].x, P[i].y, P[i].z);
      this.n.push(w.x, w.y, w.z);
      this.uv.push(U[i][0], U[i][1]);
    }
  }
  // a-b-c-d en orden alrededor del contorno; la cara queda mirando hacia want
  quad(a, b, c, d, want, uvs = [[0, 0], [1, 0], [1, 1], [0, 1]]) {
    this.tri(a, b, c, want, [uvs[0], uvs[1], uvs[2]]);
    this.tri(a, c, d, want, [uvs[0], uvs[2], uvs[3]]);
  }
  geometry() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    return g;
  }
}

// Triangula un polígono de planta (con huecos) → índices sobre [contorno, ...huecos]
function triangulate(contour, holes = []) {
  let c = contour.map(([x, y]) => new THREE.Vector2(x, y));
  if (!THREE.ShapeUtils.isClockWise(c)) c = c.reverse();
  const hs = holes.map((h) => {
    const v = h.map(([x, y]) => new THREE.Vector2(x, y));
    return THREE.ShapeUtils.isClockWise(v) ? v.reverse() : v;
  });
  const faces = THREE.ShapeUtils.triangulateShape(c, hs);
  const pts = [c, ...hs].flat().map((v) => [v.x, v.y]);
  return { pts, faces };
}

export function createView3D(container, { onRoomSelected, onCeilingsChange } = {}) {
  // ── Renderizadores
  const renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  container.appendChild(renderer.domElement);

  const labelRenderer = new CSS2DRenderer();
  labelRenderer.domElement.className = 'label-layer';
  container.appendChild(labelRenderer.domElement);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#e6ebef');

  const camera = new THREE.PerspectiveCamera(50, 1, 0.05, 300);
  const controls = new OrbitControls(camera, labelRenderer.domElement);
  controls.enableDamping = true;
  controls.dampingFactor = 0.08;
  controls.maxDistance = 70;
  controls.minDistance = 0.3;
  controls.maxPolarAngle = Math.PI * 0.495;

  // ── Luces (sol genérico: la orientación real se agrega cuando se pida)
  // cielo blanco y rebote cálido claro desde el piso (para que los techos no se vean oscuros por dentro)
  scene.add(new THREE.HemisphereLight('#ffffff', '#e6ded2', 1.55));
  scene.add(new THREE.AmbientLight('#ffffff', 0.35));
  const sun = new THREE.DirectionalLight('#fff3e2', 2.0);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.02;
  scene.add(sun, sun.target);

  // ── Materiales
  const tex = makeTextures();
  const std = (color, extra = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.9, metalness: 0, ...extra });
  const MAT = {
    wall: std('#f3f1ec'),
    wallExt: std('#ebe7e0'),
    base: std('#8f8b86', { roughness: 0.6 }),
    facade: std('#e4d8c8'),
    plinth: std('#b39a63'),
    party: std('#d4cfc8'),
    top: std('#4b4845'),
    sill: std('#e9e6df', { roughness: 0.6 }),
    threshold: std('#c9c4bb', { roughness: 0.5 }),
    ceil: std('#fbfaf7'),
    roof: std('#b9b4ac'),
    ajeno: std('#cbc5bd'),
    ajenoFloor: std('#b7b0a6'),
    frame: std('#2f3033', { roughness: 0.5, metalness: 0.4 }),
    alu: std('#b8bbbf', { roughness: 0.35, metalness: 0.6 }),
    iron: std('#1c1c1e', { roughness: 0.6, metalness: 0.5 }),
    glass: new THREE.MeshPhysicalMaterial({ color: '#cfe3ee', transparent: true, opacity: 0.28, roughness: 0.05, depthWrite: false, side: THREE.DoubleSide }),
    poly: new THREE.MeshStandardMaterial({ color: '#f4f2ea', transparent: true, opacity: 0.4, roughness: 0.4, depthWrite: false, side: THREE.DoubleSide }),
    beam: std('#4a3a2e', { roughness: 0.6 }),
    door: std('#f2f0ea', { roughness: 0.6 }),
    knob: std('#c9c9c9', { metalness: 0.8, roughness: 0.3 }),
    closet: std('#e6dfd3', { roughness: 0.7 }),
    closetDoor: std('#f1ece3', { roughness: 0.55 }),
    joint: std('#8f857b'),
    granite: std('#7f7d7a', { roughness: 0.45 }),
    soffit: std('#f6f4f0', { side: THREE.DoubleSide }),
    cornice: std('#fbfaf6', { roughness: 0.8 }),
    bulb: new THREE.MeshStandardMaterial({ color: '#fffaf0', emissive: '#fff2d6', emissiveIntensity: 1.2 }),
    ground: std('#d8d2c7'),
  };
  const texMat = {};
  const matOf = (key) => {
    if (key.startsWith('tex:')) {
      const k = key.slice(4);
      if (!texMat[k]) texMat[k] = new THREE.MeshStandardMaterial({ map: tex[k], roughness: k.startsWith('wood') ? 0.6 : 0.7 });
      return texMat[k];
    }
    return MAT[key];
  };
  const meters = (key) => (key.startsWith('tex:') ? tex[key.slice(4)]?.userData.meters ?? 1 : 1);
  // Piso de un ambiente: el suyo ("floor", clave de textures.js) o el de su zona
  const floorOf = (r) => (tex[r.floor] ? r.floor : ZONE_FLOORS[r.zone] || 'woodGrey');

  // Terreno (fijo)
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(120, 120), MAT.ground);
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = -0.02;
  ground.receiveShadow = true;
  scene.add(ground);

  // ── Estado de la casa generada
  let house = null;
  let gCeil = null;
  let gLabels = null;
  let floorMeshes = [];
  let model = null;
  let H = 3.3;
  let box = null; // contorno: { minX, minY, maxX, maxY, w, h }
  let ceilingsOn = false;
  let labelsOn = true;

  function dispose(group) {
    group.traverse((o) => {
      if (o.geometry) o.geometry.dispose();
      if (o.isCSS2DObject) o.element.remove();
    });
    group.removeFromParent();
  }

  // ── Construcción
  function build(m) {
    model = m;
    H = M.ceilingOf(m);
    MAT.facade.color.set(m.facadeColor || '#e4d8c8'); // color de la fachada (opcional en el plano)
    const root = new THREE.Group();
    const accs = {};
    const acc = (key) => (accs[key] ||= new Acc());
    gCeil = new THREE.Group();
    gLabels = new THREE.Group();
    const gOpen = new THREE.Group();
    const gFix = new THREE.Group();
    root.add(gCeil, gLabels, gOpen, gFix);
    floorMeshes = [];

    const rooms = m.rooms;
    const fp = m.footprint;
    box = M.bbox([fp]);

    // ── Huecos de cada cara de muro: los vanos de cada ambiente y su paso por la cara de enfrente
    const holes = new Map();
    const addHole = (ref, j, h) => {
      const k = `${ref}#${j}`;
      if (!holes.has(k)) holes.set(k, []);
      holes.get(k).push(h);
    };
    for (const op of m.openings) {
      const g = M.openingGeom(m, op);
      if (!g) continue;
      const z0 = op.sill || 0;
      const z1 = op.glassTop ? H : Math.min(M.headOf(m, op), H);
      addHole(op.room, op.edge, { s0: op.t, s1: op.t + op.w, z0, z1 });
      if (op.type === 'niche' || g.d < 0.01) continue;
      const Q0 = M.add(g.P0, M.mul(g.m, g.d));
      const Q1 = M.add(g.P1, M.mul(g.m, g.d));
      for (const [ref, poly] of M.allPolys(m)) {
        if (ref === op.room) continue;
        for (let k = 0; k < poly.length; k++) {
          const f = M.edgeAt(poly, k);
          if (f.L < 1e-3 || M.dot(f.nIn, g.m) < 0.99) continue;
          if (Math.abs(M.dot(M.sub(Q0, f.a), f.nIn)) > 0.03) continue;
          const s0 = M.dot(M.sub(Q0, f.a), f.u), s1 = M.dot(M.sub(Q1, f.a), f.u);
          const lo = Math.max(0, Math.min(s0, s1)), hi = Math.min(f.L, Math.max(s0, s1));
          if (hi - lo > 0.01) addHole(ref, k, { s0: lo, s1: hi, z0, z1 });
        }
      }
    }

    // ── Cara de muro: rectángulos que dejan libres los huecos y los tramos abiertos
    function face(e, hs, open, bands, nIn) {
      const want = N2(nIn);
      const uniq = (arr) => [...new Set(arr.map((v) => Math.round(v * 1e4) / 1e4))].sort((a, b) => a - b);
      const S = uniq([0, e.L, ...hs.flatMap((h) => [M.clamp(h.s0, 0, e.L), M.clamp(h.s1, 0, e.L)]), ...open.flat()]);
      const Z = uniq([0, H, ...bands.map((b) => b.z0), ...hs.flatMap((h) => [M.clamp(h.z0, 0, H), M.clamp(h.z1, 0, H)])]);
      const bandAt = (z) => (bands.find((b) => z >= b.z0 && z < b.z1) || bands[bands.length - 1]).key;
      const P = (s) => M.add(e.a, M.mul(e.u, s));
      for (let i = 0; i + 1 < S.length; i++) {
        const sa = S[i], sb = S[i + 1];
        if (sb - sa < 1e-4) continue;
        const sm = (sa + sb) / 2;
        if (open.some(([lo, hi]) => sm > lo && sm < hi)) continue;
        let run = null;
        const flush = () => {
          if (!run) return;
          const k = meters(run.key);
          acc(run.key).quad(V(P(sa), run.za), V(P(sb), run.za), V(P(sb), run.zb), V(P(sa), run.zb), want,
            [[sa / k, run.za / k], [sb / k, run.za / k], [sb / k, run.zb / k], [sa / k, run.zb / k]]);
          run = null;
        };
        for (let j = 0; j + 1 < Z.length; j++) {
          const za = Z[j], zb = Z[j + 1];
          if (zb - za < 1e-4) continue;
          const zm = (za + zb) / 2;
          const covered = hs.some((h) => sm > h.s0 && sm < h.s1 && zm > h.z0 && zm < h.z1);
          const key = covered ? null : bandAt(zm);
          if (run && key === run.key) { run.zb = zb; continue; }
          flush();
          if (key) run = { key, za, zb };
        }
        flush();
      }
    }

    // Bandas de material de las caras de cada ambiente
    function roomBands(r) {
      if (r.zone === 'ajeno') return [{ z0: 0, z1: H, key: 'ajeno' }];
      if (r.zone === 'exterior') return [{ z0: 0, z1: H, key: 'wallExt' }];
      const fin = Array.isArray(r.wallFinish) && r.wallFinish.length ? r.wallFinish : null; // enchapes del ambiente
      const out = [];
      let z = 0;
      if (fin) {
        for (const b of [...fin].sort((p, q) => p.z0 - q.z0)) {
          if (b.z0 >= H) break;
          if (b.z0 > z) out.push({ z0: z, z1: b.z0, key: 'wall' });
          out.push({ z0: b.z0, z1: Math.min(b.z1, H), key: `tex:${b.tex}` });
          z = Math.min(b.z1, H);
        }
      } else {
        out.push({ z0: 0, z1: BASEBOARD, key: 'base' });
        z = BASEBOARD;
      }
      if (z < H) out.push({ z0: z, z1: H, key: 'wall' });
      return out;
    }

    for (const r of rooms) {
      const bands = roomBands(r);
      r.poly.forEach((_, j) => {
        const e = M.edgeAt(r.poly, j);
        if (e.L < 1e-3) return;
        // tramos donde otro ambiente toca sin muro (p. ej. ambientes pegados): no llevan cara
        const open = M.facingEdges(m, r.id, j).filter((f) => f.ref !== M.FOOT && f.d <= 0.01).map((f) => [f.lo, f.hi]);
        face(e, holes.get(`${r.id}#${j}`) || [], open, bands, e.nIn);
      });
    }

    // Caras exteriores: fachada (con zócalo) al frente y medianeras en los demás lados
    let frontY = box.minY, bestL = 0;
    fp.forEach((_, k) => {
      const e = M.edgeAt(fp, k);
      if (M.sideOf(e.nIn) === 'n' && e.L > bestL) { bestL = e.L; frontY = e.a[1]; }
    });
    fp.forEach((_, k) => {
      const e = M.edgeAt(fp, k);
      if (e.L < 1e-3) return;
      const facade = Math.max(e.a[1], e.b[1]) <= frontY + 0.3;
      const bands = facade ? [{ z0: 0, z1: PLINTH, key: 'plinth' }, { z0: PLINTH, z1: H, key: 'facade' }] : [{ z0: 0, z1: H, key: 'party' }];
      face(e, holes.get(`${M.FOOT}#${k}`) || [], [], bands, e.nIn);
    });

    // Tapa de los muros
    {
      const { pts, faces } = triangulate(fp, rooms.map((r) => r.poly));
      for (const [a, b, c] of faces) acc('top').tri(V(pts[a], H), V(pts[b], H), V(pts[c], H), UP);
    }

    // ── Vanos: derrames (jambas, alféizar, dintel), umbrales y hornacinas
    const sameEdge = (op) => m.openings.filter((o) => o !== op && o.room === op.room && o.edge === op.edge);
    for (const op of m.openings) {
      const g = M.openingGeom(m, op);
      if (!g) continue;
      const z0 = op.sill || 0;
      const z1 = op.glassTop ? H : Math.min(M.headOf(m, op), H);
      const U = N2(g.u);
      if (op.type === 'niche') {
        const dep = Math.min(op.depth ?? 0.12, Math.max(g.d - 0.03, 0.02));
        const B0 = M.add(g.P0, M.mul(g.m, dep)), B1 = M.add(g.P1, M.mul(g.m, dep));
        acc('wall').quad(V(B0, z0), V(B1, z0), V(B1, z1), V(B0, z1), N2(g.nIn));
        acc('wall').quad(V(g.P0, z0), V(B0, z0), V(B0, z1), V(g.P0, z1), U);
        acc('wall').quad(V(g.P1, z0), V(B1, z0), V(B1, z1), V(g.P1, z1), U.clone().negate());
        acc('sill').quad(V(g.P0, z0), V(g.P1, z0), V(B1, z0), V(B0, z0), UP);
        acc('wall').quad(V(g.P0, z1), V(g.P1, z1), V(B1, z1), V(B0, z1), DOWN);
        continue;
      }
      if (g.d < 0.01) continue;
      const Q0 = M.add(g.P0, M.mul(g.m, g.d)), Q1 = M.add(g.P1, M.mul(g.m, g.d));
      // jambas (se omiten donde otro vano de la misma pared continúa el hueco, p. ej. puerta + paño de vidrio)
      const others = sameEdge(op);
      const abuts = (s) => others.some((o) => (Math.abs(o.t - s) < 0.006 || Math.abs(o.t + o.w - s) < 0.006)
        && (o.sill || 0) <= z0 + 1e-3 && (o.glassTop ? H : M.headOf(m, o)) >= z1 - 1e-3);
      if (!abuts(op.t)) acc('wall').quad(V(g.P0, z0), V(Q0, z0), V(Q0, z1), V(g.P0, z1), U);
      if (!abuts(op.t + op.w)) acc('wall').quad(V(g.P1, z0), V(Q1, z0), V(Q1, z1), V(g.P1, z1), U.clone().negate());
      if (z0 > 1e-3) acc('sill').quad(V(g.P0, z0), V(g.P1, z0), V(Q1, z0), V(Q0, z0), UP);
      else acc('threshold').quad(V(g.P0, 0.003), V(g.P1, 0.003), V(Q1, 0.003), V(Q0, 0.003), UP);
      if (z1 < H - 1e-3) acc('wall').quad(V(g.P0, z1), V(g.P1, z1), V(Q1, z1), V(Q0, z1), DOWN);
      buildOpening(gOpen, op, g, z0, z1);
    }

    // ── Pisos (uno por ambiente, para poder hacer doble clic y entrar)
    for (const r of rooms) {
      const key = r.zone === 'ajeno' ? 'ajenoFloor' : `tex:${floorOf(r)}`;
      const k = meters(key);
      const a = new Acc();
      const { pts, faces } = triangulate(r.poly);
      for (const [i, j, l] of faces) {
        a.tri(V(pts[i], 0), V(pts[j], 0), V(pts[l], 0), UP, [pts[i], pts[j], pts[l]].map(([x, y]) => [x / k, y / k]));
      }
      const mesh = new THREE.Mesh(a.geometry(), matOf(key));
      mesh.receiveShadow = true;
      mesh.userData.room = r.id;
      root.add(mesh);
      floorMeshes.push(mesh);
      // lo que no es de la casa (p. ej. la escalera de un vecino) se ve como un bloque cerrado
      if (r.zone === 'ajeno') for (const [i, j, l] of faces) acc('ajeno').tri(V(pts[i], H), V(pts[j], H), V(pts[l], H), UP);
    }

    // ── Techos (capa "Techos"): cielo raso de cada ambiente techado y losa encima; policarbonato del patio
    {
      const ca = new Acc(), ra = new Acc();
      const covered = rooms.filter((r) => !r.open && r.zone !== 'ajeno');
      for (const r of covered) {
        const { pts, faces } = triangulate(r.poly);
        for (const [i, j, l] of faces) ca.tri(V(pts[i], H), V(pts[j], H), V(pts[l], H), DOWN);
      }
      const openRooms = rooms.filter((r) => r.open);
      const T = H + ROOF_T;
      const { pts, faces } = triangulate(fp, openRooms.map((r) => r.poly));
      for (const [i, j, l] of faces) ra.tri(V(pts[i], T), V(pts[j], T), V(pts[l], T), UP);
      const rim = (poly, outward) => poly.forEach((_, k) => {
        const e = M.edgeAt(poly, k);
        if (e.L < 1e-3) return;
        const n = outward ? e.nIn : e.nIn; // contorno: nIn mira afuera · patio/lavandería: hacia su interior
        ra.quad(V(e.a, H), V(e.b, H), V(e.b, T), V(e.a, T), N2(n));
      });
      rim(fp, true);
      for (const r of openRooms) rim(r.poly, false);
      for (const [a, mat] of [[ca, MAT.ceil], [ra, MAT.roof]]) {
        const mesh = new THREE.Mesh(a.geometry(), mat);
        mesh.receiveShadow = true;
        mesh.castShadow = mat === MAT.roof;
        gCeil.add(mesh);
      }
      for (const r of rooms.filter((x) => x.open === 'poly')) addPolyRoof(gCeil, r.poly, Math.min(POLY_H, H - 0.05));
    }

    // Techo inclinado (p. ej. bajo una escalera): "slope": { low: 's'|'n'|'w'|'e', lo, hi } en el ambiente.
    // low = lado donde el techo es más bajo (lo m); al lado opuesto llega a hi m.
    for (const r of rooms.filter((x) => x.slope)) {
      const b = M.bbox([r.poly]);
      const { low = 's' } = r.slope;
      const lo = Math.min(r.slope.lo ?? 1.6, H), hi = Math.min(r.slope.hi ?? H, H);
      const f = ([x, y]) => (low === 's' ? (y - b.minY) / b.h : low === 'n' ? (b.maxY - y) / b.h : low === 'w' ? (x - b.minX) / b.w : (b.maxX - x) / b.w);
      const P = (p) => V(p, lo + (hi - lo) * f(p));
      const c00 = [b.minX, b.minY], c10 = [b.maxX, b.minY], c11 = [b.maxX, b.maxY], c01 = [b.minX, b.maxY];
      const geo = new THREE.BufferGeometry().setFromPoints([P(c00), P(c10), P(c11), P(c00), P(c11), P(c01)]);
      geo.computeVertexNormals();
      const s = new THREE.Mesh(geo, MAT.soffit);
      s.castShadow = true;
      root.add(s);
      // relleno sobre el lado bajo, desde el plano inclinado hasta el techo
      const [A, B, n] = { s: [c00, c10, [0, -1]], n: [c11, c01, [0, 1]], w: [c01, c00, [-1, 0]], e: [c10, c11, [1, 0]] }[low];
      const blk = new Acc();
      blk.quad(V(A, lo), V(B, lo), V(B, H), V(A, H), N2(n));
      root.add(new THREE.Mesh(blk.geometry(), MAT.wall));
    }

    // ── Empotrados
    for (const fx of m.fixtures || []) buildFixture(gFix, fx);

    // ── Acabados del techo (opcionales, según "ceilingDeco" del plano): cornisa de yeso arriba de los muros,
    //    florón al centro (donde va el foco) y adornos en las esquinas
    const deco = { cornice: false, rosette: false, corners: false, ...(m.ceilingDeco || {}) };
    for (const r of rooms) {
      if (r.open || r.zone === 'ajeno' || r.zone === 'exterior' || r.slope) continue;
      if (deco.cornice) r.poly.forEach((_, j) => {
        const e = M.edgeAt(r.poly, j);
        if (e.L < 0.05) return;
        // tramos sin cornisa: donde no hay muro o el vano llega hasta el techo
        const gaps = [
          ...M.facingEdges(m, r.id, j).filter((f) => f.ref !== M.FOOT && f.d <= 0.01).map((f) => [f.lo, f.hi]),
          ...(holes.get(`${r.id}#${j}`) || []).filter((h) => h.z1 > H - CORNICE_H).map((h) => [h.s0, h.s1]),
        ].sort((a, b) => a[0] - b[0]);
        let s = 0;
        for (const [lo, hi] of [...gaps, [e.L, e.L]]) {
          if (lo - s > 0.02) addCornice(root, e, s, Math.min(lo, e.L));
          s = Math.max(s, hi);
        }
      });
      if (r.mini) continue;
      if (deco.rosette) addRosette(gCeil, labelPoint(r.poly), M.bbox([r.poly]));
      if (deco.corners) r.poly.forEach((p, k) => {
        const a = M.edgeAt(r.poly, k - 1), b = M.edgeAt(r.poly, k);
        if (M.cross(a.u, b.u) <= 0.2) return; // solo esquinas convexas
        const bis = M.add(b.u, M.mul(a.u, -1));
        const L = M.len(bis);
        if (L < 1e-6) return;
        addCornerOrnament(gCeil, M.add(p, M.mul(bis, 0.3 / L)));
      });
    }

    // ── Mallas por material
    for (const [key, a] of Object.entries(accs)) {
      const mesh = new THREE.Mesh(a.geometry(), matOf(key));
      mesh.castShadow = !['threshold', 'top'].includes(key);
      mesh.receiveShadow = true;
      mesh.userData.walls = true;
      root.add(mesh);
    }

    // ── Nombres de ambientes
    for (const r of rooms) {
      if (r.zone === 'ajeno' || r.mini) continue;
      const c = labelPoint(r.poly);
      const div = document.createElement('div');
      div.className = 'label3d';
      div.textContent = r.name;
      div.addEventListener('click', () => { flyToRoom(r.id); onRoomSelected?.(r.id); });
      const lab = new CSS2DObject(div);
      lab.position.copy(V(c, H + 0.4));
      gLabels.add(lab);
    }

    gCeil.visible = ceilingsOn;
    gLabels.visible = labelsOn;
    return root;
  }

  // Punto interior holgado para la etiqueta
  function labelPoint(poly) {
    const c = M.centroid(poly);
    if (M.pointInPoly(c, poly)) return c;
    const b = M.bbox([poly]);
    let best = c, bd = -1;
    for (let i = 1; i < 10; i++) for (let j = 1; j < 10; j++) {
      const p = [b.minX + (b.w * i) / 10, b.minY + (b.h * j) / 10];
      if (!M.pointInPoly(p, poly)) continue;
      const d = Math.min(...poly.map((_, k) => {
        const e = M.edgeAt(poly, k);
        const s = M.clamp(M.dot(M.sub(p, e.a), e.u), 0, e.L);
        return M.dist(p, M.add(e.a, M.mul(e.u, s)));
      }));
      if (d > bd) { bd = d; best = p; }
    }
    return best;
  }

  // Caja orientada: a lo largo de u (s0..s1), hacia m = (u.y, -u.x) (k0..k1), de altura z0..z1
  function slab(P, u, s0, s1, k0, k1, z0, z1, mat, shadow = true) {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(Math.max(s1 - s0, 1e-3), Math.max(z1 - z0, 1e-3), Math.max(k1 - k0, 1e-3)), mat);
    const mv = [u[1], -u[0]];
    const c = M.add(M.add(P, M.mul(u, (s0 + s1) / 2)), M.mul(mv, (k0 + k1) / 2));
    mesh.position.set(c[0], (z0 + z1) / 2, -c[1]);
    mesh.rotation.y = Math.atan2(u[1], u[0]);
    mesh.castShadow = shadow && mat !== MAT.glass;
    mesh.receiveShadow = true;
    return mesh;
  }

  // ── Ventanas, paños de vidrio y puertas
  function buildOpening(G, op, g, z0, z1) {
    const def = OPENING_TYPES[op.type] || {};
    const { P0, u, d } = g;
    const w = op.w;
    const mid = d / 2;
    if (def.window) {
      const ft = 0.045;
      G.add(slab(P0, u, 0, w, mid - 0.006, mid + 0.006, z0, z1, MAT.glass, false));
      G.add(slab(P0, u, 0, ft, mid - 0.03, mid + 0.03, z0, z1, MAT.frame));
      G.add(slab(P0, u, w - ft, w, mid - 0.03, mid + 0.03, z0, z1, MAT.frame));
      G.add(slab(P0, u, 0, w, mid - 0.03, mid + 0.03, z0, z0 + ft, MAT.frame));
      G.add(slab(P0, u, 0, w, mid - 0.03, mid + 0.03, z1 - ft, z1, MAT.frame));
      if (w > 0.9 && op.type !== 'glasspanel') G.add(slab(P0, u, w / 2 - 0.02, w / 2 + 0.02, mid - 0.03, mid + 0.03, z0, z1, MAT.frame));
      if (op.type === 'glasspanel' && z1 - z0 > 2.4) G.add(slab(P0, u, 0, w, mid - 0.03, mid + 0.03, 2.1, 2.14, MAT.frame));
      if (op.grille) {
        // reja de fierro por fuera
        const k = d + 0.05;
        for (let s = 0.08; s < w - 0.04; s += 0.13) G.add(slab(P0, u, s - 0.011, s + 0.011, k - 0.011, k + 0.011, z0 - 0.05, z1 + 0.05, MAT.iron));
        for (const h of [z0 + 0.15, (z0 + z1) / 2 + 0.25, z1 - 0.1]) G.add(slab(P0, u, 0, w, k - 0.012, k + 0.012, h - 0.012, h + 0.012, MAT.iron));
      }
      return;
    }
    if (!def.door) return; // vano sin puerta

    const head = Math.min(M.headOf(m3(), op), H);
    // vidrio encima de la puerta hasta el techo
    if (op.glassTop && head < H - 0.02) {
      G.add(slab(P0, u, 0, w, mid - 0.006, mid + 0.006, head, H, MAT.glass, false));
      G.add(slab(P0, u, 0, w, mid - 0.025, mid + 0.025, head - 0.02, head + 0.02, MAT.alu));
      G.add(slab(P0, u, 0, 0.03, mid - 0.025, mid + 0.025, head, H, MAT.alu));
      G.add(slab(P0, u, w - 0.03, w, mid - 0.025, mid + 0.025, head, H, MAT.alu));
    }
    const outward = op.swing === 'out';
    const openDir = outward ? g.m : g.nIn;
    const phi = THREE.MathUtils.degToRad(op.type === 'irondoor' ? 0 : op.type === 'glassdoor' ? 55 : 70);
    const leaves = Array.isArray(op.leaves) ? [[true, op.leaves[0]], [false, op.leaves[1]]] : [[op.hinge !== 'end', w]];
    const hd = head - 0.01;
    for (const [atStart, lw] of leaves) {
      const Hp = M.add(atStart ? P0 : g.P1, M.mul(g.m, outward ? d : 0));
      const closed = atStart ? u : M.mul(u, -1);
      const dir = M.add(M.mul(closed, Math.cos(phi)), M.mul(openDir, Math.sin(phi)));
      const leaf = new THREE.Group();
      leaf.position.copy(V(Hp, 0));
      leaf.rotation.y = Math.atan2(dir[1], dir[0]);
      const part = (x0, x1, y0, y1, th, mat) => {
        const b = new THREE.Mesh(new THREE.BoxGeometry(x1 - x0, y1 - y0, th), mat);
        b.position.set((x0 + x1) / 2, (y0 + y1) / 2, 0);
        b.castShadow = mat !== MAT.glass;
        leaf.add(b);
      };
      const L = lw - 0.01;
      if (op.type === 'door') {
        part(0, L, 0, hd, 0.04, MAT.door);
        for (const z of [-0.035, 0.035]) {
          const k = new THREE.Mesh(new THREE.SphereGeometry(0.028, 12, 8), MAT.knob);
          k.position.set(L - 0.07, 1.0, z);
          leaf.add(k);
        }
      } else if (op.type === 'glassdoor') {
        // vidrio templado, con herrajes arriba y abajo
        part(0, L, 0, hd, 0.012, MAT.glass);
        part(0, 0.12, hd - 0.05, hd, 0.03, MAT.alu);
        part(0, 0.12, 0, 0.05, 0.03, MAT.alu);
        part(L - 0.04, L - 0.02, 0.9, 1.15, 0.05, MAT.alu); // jalador
      } else if (op.type === 'irondoor') {
        // puerta de fierro con vidrio y abanico superior
        part(0, L, 0, hd, 0.01, MAT.glass);
        for (const [y, t] of [[0.03, 0.06], [hd - 0.03, 0.06], [1.05, 0.04], [1.5, 0.04], [0.35, 0.04]]) part(0, L, y - t / 2, y + t / 2, 0.04, MAT.iron);
        part(0, 0.05, 0, hd, 0.04, MAT.iron);
        part(L - 0.05, L, 0, hd, 0.04, MAT.iron);
        for (let i = 1; i < 5; i++) part(L * i / 5 - 0.009, L * i / 5 + 0.009, 0.35, 1.5, 0.03, MAT.iron);
        const arc = new THREE.Mesh(new THREE.TorusGeometry(L * 0.36, 0.012, 6, 24, Math.PI), MAT.iron);
        arc.position.set(L / 2, 1.55, 0);
        leaf.add(arc);
      }
      G.add(leaf);
    }
  }
  const m3 = () => model;

  // ── Empotrados: closet de piso a techo con puertas, muebles bajos y altos
  function buildFixture(G, fx) {
    const g = M.fixtureGeom(model, fx);
    if (!g) return;
    const { P0, u } = g;
    const z0 = fx.z0 || 0;
    const z1 = fx.z1 === null || fx.z1 === undefined ? H : Math.min(fx.z1, H);
    const w = fx.w, dep = fx.depth;
    // hacia el interior del ambiente = k negativo (m apunta hacia el muro)
    if (fx.type === 'dropwall') {
      G.add(slab(P0, u, 0, w, -dep, 0, z0, z1, MAT.wall));
      return;
    }
    G.add(slab(P0, u, 0.002, w - 0.002, -(dep - 0.02), 0, z0, z1, MAT.closet));
    if (fx.type === 'closet') {
      const n = Math.max(1, Math.round(w / 0.55));
      const pw = w / n;
      const split = z1 - z0 > 2.5 ? Math.min(z0 + 2.2, z1 - 0.4) : null; // maleteros arriba
      for (let i = 0; i < n; i++) {
        const a = i * pw + 0.003, b = (i + 1) * pw - 0.003;
        const zs = split ? [[z0 + 0.08, split - 0.003], [split + 0.003, z1 - 0.01]] : [[z0 + 0.08, z1 - 0.01]];
        for (const [za, zb] of zs) G.add(slab(P0, u, a, b, -dep, -(dep - 0.02), za, zb, MAT.closetDoor));
        const hx = i % 2 ? a + 0.05 : b - 0.05; // jaladores junto al encuentro de cada par de puertas
        G.add(slab(P0, u, hx - 0.008, hx + 0.008, -dep - 0.02, -dep, z0 + 0.95, z0 + 1.25, MAT.alu));
      }
      G.add(slab(P0, u, 0.002, w - 0.002, -(dep - 0.005), -(dep - 0.02), z0, z0 + 0.08, MAT.joint)); // zócalo
    } else if (fx.type === 'lowcab') {
      G.add(slab(P0, u, 0, w, -(dep + 0.02), 0, z1 - 0.03, z1, MAT.granite));
    }
  }

  // Cornisa escalonada a lo largo de un borde (tramo s0..s1), hacia el interior del ambiente
  function addCornice(G, e, s0, s1) {
    for (const [k, dz] of [[0.035, CORNICE_H], [0.075, 0.08], [0.11, 0.04]]) {
      const mesh = slab(e.a, e.u, s0, s1, -k, 0, H - dz, H - 0.001, MAT.cornice, false);
      G.add(mesh);
    }
  }
  // Florón de yeso con el foco al centro
  function addRosette(G, c, b) {
    const r = M.clamp(Math.min(b.w, b.h) * 0.12, 0.2, 0.4);
    const at = (mesh, z) => { mesh.position.copy(V(c, z)); G.add(mesh); return mesh; };
    at(new THREE.Mesh(new THREE.CylinderGeometry(r, r * 1.04, 0.02, 40), MAT.cornice), H - 0.01);
    for (const [rr, tt] of [[r * 0.92, 0.02], [r * 0.62, 0.016], [r * 0.3, 0.014]]) {
      const ring = at(new THREE.Mesh(new THREE.TorusGeometry(rr, tt, 8, 40), MAT.cornice), H - 0.022);
      ring.rotation.x = Math.PI / 2;
    }
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      const leaf = at(new THREE.Mesh(new THREE.SphereGeometry(0.045, 10, 6), MAT.cornice), H - 0.025);
      leaf.scale.set(1.6, 0.35, 0.8);
      leaf.position.x += Math.cos(a) * r * 0.77;
      leaf.position.z += Math.sin(a) * r * 0.77;
      leaf.rotation.y = -a;
    }
    at(new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.03, 0.08, 16), MAT.alu), H - 0.06);
    at(new THREE.Mesh(new THREE.SphereGeometry(0.06, 16, 12), MAT.bulb), H - 0.13);
  }
  // Adorno pequeño de yeso en una esquina del techo
  function addCornerOrnament(G, p) {
    const at = (mesh, z) => { mesh.position.copy(V(p, z)); G.add(mesh); return mesh; };
    at(new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.075, 0.012, 8), MAT.cornice), H - 0.006);
    at(new THREE.Mesh(new THREE.SphereGeometry(0.03, 10, 6), MAT.cornice), H - 0.012).scale.set(1, 0.5, 1);
  }

  // Techo de policarbonato con viguetas (patio)
  function addPolyRoof(G, poly, h) {
    const a = new Acc();
    const { pts, faces } = triangulate(poly);
    for (const [i, j, l] of faces) a.tri(V(pts[i], h), V(pts[j], h), V(pts[l], h), UP);
    G.add(new THREE.Mesh(a.geometry(), MAT.poly));
    poly.forEach((_, k) => {
      const e = M.edgeAt(poly, k);
      G.add(slab(e.a, e.u, 0, e.L, -0.06, 0, h - 0.08, h, MAT.beam));
    });
    const b = M.bbox([poly]);
    const alongX = b.w >= b.h; // viguetas paralelas al lado corto
    const n = Math.max(1, Math.round((alongX ? b.w : b.h) / 0.9));
    for (let i = 1; i < n; i++) {
      const t = (i / n) * (alongX ? b.w : b.h);
      const P = alongX ? [b.minX + t, b.minY] : [b.minX, b.minY + t];
      const dir = alongX ? [0, 1] : [1, 0];
      G.add(slab(P, dir, 0, alongX ? b.h : b.w, -0.025, 0.025, h - 0.07, h, MAT.beam));
    }
  }

  // ── Cámara
  let anim = null;
  function flyTo(pos, target, ms = 900) {
    anim = { p0: camera.position.clone(), t0: controls.target.clone(), p1: pos.clone(), t1: target.clone(), start: performance.now(), ms };
  }
  const center = () => V([box.minX + box.w / 2, box.minY + box.h / 2], 0);
  // en un lienzo angosto (vista 2D + 3D) la cámara se aleja para que entre la casa completa
  const far = () => Math.min(1.6, Math.max(1, (1.45 / Math.max(0.3, container.clientWidth / Math.max(1, container.clientHeight))) ** 0.45));
  const presets = {
    general: () => [center().add(new THREE.Vector3(box.w * 0.95, Math.max(box.w, box.h) * 0.9, box.h * 0.78).multiplyScalar(far())), center()],
    planta: () => [center().add(new THREE.Vector3(0, Math.max(box.w, box.h) * 1.75 * Math.min(far(), 1.25), 0.01)), center()],
    fachada: () => [V([box.minX + box.w / 2, box.minY - 7.5 * far()], 1.7), V([box.minX + box.w / 2, box.minY], 1.7)],
  };
  function setPreset(name) {
    if (!box) return;
    const [p, t] = presets[name]();
    setCeilings(false);
    setFov(50);
    controls.maxPolarAngle = Math.PI * 0.495;
    flyTo(p, t);
  }
  function jumpTo(name) {
    const [p, t] = presets[name]();
    camera.position.copy(p);
    controls.target.copy(t);
    controls.update();
  }
  // Entrar a un ambiente: de pie en la esquina desde donde más se ve, mirando en diagonal, con lente más abierto
  function flyToRoom(id) {
    const r = model?.rooms.find((x) => x.id === id);
    if (!r) return;
    const c = labelPoint(r.poly);
    const bb = M.bbox([r.poly]);
    setCeilings(!r.open);
    controls.maxPolarAngle = Math.PI * 0.95;
    setFov(72);
    // ambientes angostos (pasadizo, lavandería, entrada…): desde el centro, mirando su puerta más ancha
    if (Math.min(bb.w, bb.h) < 1.2) {
      const door = doorsOf(r.id).sort((a, b) => b.w - a.w)[0];
      if (door) {
        const away = M.sub(c, door.at);
        const k = M.len(away) || 1;
        const pos = M.add(c, M.mul(away, Math.min(0.35, k * 0.5) / k));
        flyTo(V(pos, 1.55), V(door.at, 1.2));
        return;
      }
    }
    let best = null;
    r.poly.forEach((v, k) => {
      const a = M.edgeAt(r.poly, k - 1), b = M.edgeAt(r.poly, k);
      if (M.cross(a.u, b.u) <= 0.2) return; // esquinas convexas
      const bis = M.add(b.u, M.mul(a.u, -1));
      const p = M.add(v, M.mul(bis, Math.min(0.3, M.dist(v, c) * 0.3) / M.len(bis)));
      if (!M.pointInPoly(p, r.poly)) return;
      const score = M.dist(p, c) - 0.05 * p[1]; // a igualdad, la esquina hacia el fondo (se mira hacia la calle)
      if (!best || score > best.score) best = { p, score };
    });
    const pos = best ? best.p : c;
    const look = best ? M.add(c, M.mul(M.sub(c, pos), 0.6)) : M.add(c, [0, 1]);
    flyTo(V(pos, 1.55), V(look, 1.25));
  }
  // Puertas y vanos de piso de un ambiente (propios o del ambiente vecino): centro del lado que da a este ambiente
  function doorsOf(id) {
    const out = [];
    const room = model.rooms.find((r) => r.id === id);
    for (const op of model.openings) {
      if ((op.sill || 0) > 0.01) continue;
      const g = M.openingGeom(model, op);
      if (!g) continue;
      const mid = M.add(g.P0, M.mul(g.u, op.w / 2));
      if (op.room === id) { out.push({ w: op.w, at: mid }); continue; }
      const far = M.add(mid, M.mul(g.m, g.d));
      const inward = M.add(far, M.mul(g.m, 0.05));
      if (M.pointInPoly(inward, room.poly)) out.push({ w: op.w, at: far });
    }
    return out;
  }
  function setFov(f) {
    camera.fov = f;
    camera.updateProjectionMatrix();
  }
  function setCeilings(on) {
    ceilingsOn = on;
    if (gCeil) gCeil.visible = on;
    onCeilingsChange?.(on);
  }

  // Doble clic en un piso: entrar a ese ambiente
  const ray = new THREE.Raycaster();
  labelRenderer.domElement.addEventListener('dblclick', (e) => {
    const rect = renderer.domElement.getBoundingClientRect();
    const ndc = new THREE.Vector2(((e.clientX - rect.left) / rect.width) * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1);
    ray.setFromCamera(ndc, camera);
    const hit = ray.intersectObjects(floorMeshes, false)[0];
    if (hit) { flyToRoom(hit.object.userData.room); onRoomSelected?.(hit.object.userData.room); }
  });

  // ── Tamaño y bucle
  function resize() {
    const w = container.clientWidth, h = container.clientHeight;
    if (!w || !h) return;
    renderer.setSize(w, h);
    labelRenderer.setSize(w, h);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  }
  new ResizeObserver(resize).observe(container);
  resize();

  // Oculta las etiquetas tapadas por muros o techos
  const occRay = new THREE.Raycaster();
  const tmpV = new THREE.Vector3();
  function updateOcclusion() {
    if (!house) return;
    const occluders = house.children.filter((o) => o.userData.walls);
    if (gCeil.visible) occluders.push(...gCeil.children);
    for (const lab of gLabels.children) {
      lab.getWorldPosition(tmpV);
      const dist = tmpV.distanceTo(camera.position);
      occRay.set(camera.position, tmpV.sub(camera.position).normalize());
      occRay.far = dist - 0.05;
      lab.element.classList.toggle('occluded', occRay.intersectObjects(occluders, false).length > 0);
    }
  }

  let running = false;
  let tick = 0;
  function frame(now) {
    if (!running) return;
    if (anim) {
      const k = Math.min(1, (now - anim.start) / anim.ms);
      const e = k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2;
      camera.position.lerpVectors(anim.p0, anim.p1, e);
      controls.target.lerpVectors(anim.t0, anim.t1, e);
      if (k >= 1) anim = null;
    }
    controls.update();
    if (labelsOn && tick++ % 6 === 0) updateOcclusion();
    renderer.render(scene, camera);
    labelRenderer.render(scene, camera);
    requestAnimationFrame(frame);
  }

  return {
    start() { if (!running) { running = true; resize(); requestAnimationFrame(frame); } },
    stop() { running = false; },
    // Regenera la casa con el plano dado (conserva la cámara)
    setModel(m) {
      const first = !house;
      const next = build(m);
      if (house) dispose(house);
      house = next;
      scene.add(house);
      const c = center();
      const ext = Math.max(box.w, box.h) * 0.75;
      sun.position.copy(c).add(new THREE.Vector3(-7, 20, 9));
      sun.target.position.copy(c);
      Object.assign(sun.shadow.camera, { left: -ext, right: ext, top: ext, bottom: -ext, near: 1, far: 70 });
      sun.shadow.camera.updateProjectionMatrix();
      if (first) jumpTo('general');
    },
    setPreset,
    flyToRoom,
    setCeilings,
    setLabels(on) {
      labelsOn = on;
      if (gLabels) gLabels.visible = on;
      labelRenderer.domElement.classList.toggle('hidden-labels', !on);
    },
  };
}
