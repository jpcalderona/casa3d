import { defineConfig } from 'vite';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// Guardado del editor del plano:
//   GET  /__plan            → { plan, mtime } (data/plano.json)
//   GET  /__plan/inicial    → { plan } (data/plano-inicial.json: el plano armado con el croquis y las fotos)
//   POST /__plan            → guarda data/plano.json; antes copia la versión anterior a data/historial/
//                             (cada 3 min como máximo, o siempre con la cabecera x-snapshot: 1 = botón Guardar)
//   POST /__plan/respaldo   → guarda una copia aparte en data/historial/ (versiones encontradas en el navegador)
const ROOT = fileURLToPath(new URL('./', import.meta.url));
const DATA = path.join(ROOT, 'data');
const PLAN_FILE = path.join(DATA, 'plano.json');
const INITIAL_FILE = path.join(DATA, 'plano-inicial.json');
const HIST = path.join(DATA, 'historial');
const AUTO_EVERY_MS = 3 * 60 * 1000;
const KEEP_AUTO = 200;
const PROJECT_ID = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).name || 'plano';

// JSON legible: los pares [x, y] quedan en una sola línea
function pretty(obj) {
  return JSON.stringify(obj, null, 2).replace(/\[\s+(-?[\d.e-]+),\s+(-?[\d.e-]+)\s+\]/g, '[$1, $2]') + '\n';
}
const stamp = () => {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
};

// Escritura segura: archivo temporal + renombrar (si el proceso muere a medias, el plano no queda roto)
function writeSafe(file, text) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.tmp`;
  fs.writeFileSync(tmp, text);
  try {
    fs.renameSync(tmp, file);
  } catch {
    fs.writeFileSync(file, text);
    fs.rmSync(tmp, { force: true });
  }
}

let lastAuto = 0;
function snapshot(kind) {
  if (!fs.existsSync(PLAN_FILE)) return;
  fs.mkdirSync(HIST, { recursive: true });
  fs.copyFileSync(PLAN_FILE, path.join(HIST, `${kind}-${stamp()}.json`));
  // las copias automáticas se rotan; las demás (guardado manual, navegador, recuperaciones) se conservan
  const autos = fs.readdirSync(HIST).filter((f) => f.startsWith('auto-')).sort();
  for (const f of autos.slice(0, Math.max(0, autos.length - KEEP_AUTO))) fs.rmSync(path.join(HIST, f), { force: true });
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let body = '';
    req.on('data', (c) => {
      body += c;
      if (body.length > 5e6) req.destroy();
    });
    req.on('end', () => resolve(body));
    req.on('error', reject);
  });
}

function parsePlan(body) {
  const plan = JSON.parse(body);
  if (!Array.isArray(plan.footprint) || plan.footprint.length < 3 || !Array.isArray(plan.rooms)) throw new Error('plano inválido');
  return plan;
}

function readPlan(file) {
  try {
    return { plan: JSON.parse(fs.readFileSync(file, 'utf8')), mtime: fs.statSync(file).mtimeMs };
  } catch {
    return { plan: null, mtime: 0 }; // todavía no existe
  }
}

function planStore(server) {
  server.middlewares.use('/__plan', async (req, res) => {
    res.setHeader('content-type', 'application/json');
    res.setHeader('cache-control', 'no-store');
    const send = (code, obj) => { res.statusCode = code; res.end(JSON.stringify(obj)); };
    const route = (req.url || '/').split('?')[0];
    try {
      if (req.method === 'GET' && route === '/') return send(200, readPlan(PLAN_FILE));
      if (req.method === 'GET' && route === '/inicial') return send(200, readPlan(INITIAL_FILE));
      if (req.method === 'GET' && route === '/info') return send(200, { project: PROJECT_ID, root: ROOT });
      if (req.method === 'POST' && route === '/') {
        const plan = parsePlan(await readBody(req));
        const manual = req.headers['x-snapshot'] === '1';
        if (manual) snapshot('guardado');
        else if (Date.now() - lastAuto > AUTO_EVERY_MS) { snapshot('auto'); lastAuto = Date.now(); }
        writeSafe(PLAN_FILE, pretty(plan));
        return send(200, { ok: true, mtime: fs.statSync(PLAN_FILE).mtimeMs });
      }
      if (req.method === 'POST' && route === '/respaldo') {
        const plan = parsePlan(await readBody(req));
        const name = `navegador-${stamp()}.json`;
        writeSafe(path.join(HIST, name), pretty(plan));
        return send(200, { ok: true, file: `data/historial/${name}` });
      }
      return send(405, { ok: false });
    } catch (e) {
      return send(400, { ok: false, error: e.message });
    }
  });
}

export default defineConfig({
  define: { __PROJECT_ID__: JSON.stringify(PROJECT_ID) },
  plugins: [{ name: 'plan-store', configureServer: planStore, configurePreviewServer: planStore }],
  // los datos y las fotos no recargan la página al cambiar (el plano lo maneja el editor)
  server: { watch: { ignored: ['**/data/**', '**/fotos/**', '**/screenshots/**'] } },
});
