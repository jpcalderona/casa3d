// npm run check — abre la app en un navegador invisible (el Chrome o Edge instalado, sin descargar
// navegadores), guarda capturas del plano 2D, del modelo 3D y de la vista 2D + 3D, y lista los errores de consola.
// Nunca escribe el plano del usuario: los guardados se interceptan.
import { createServer } from 'vite';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { launchBrowser } from './navegador.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const outDir = path.join(root, 'screenshots');
fs.mkdirSync(outDir, { recursive: true });
const project = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).name;

let url = process.env.CHECK_URL || 'http://127.0.0.1:5173/';
let server = null;

// ¿El servidor de esa dirección es el de ESTE proyecto? (otro proyecto podría estar usando el mismo puerto)
async function ours(u) {
  try {
    const r = await fetch(new URL('/__plan/info', u), { signal: AbortSignal.timeout(2000) });
    return r.ok && (await r.json()).project === project;
  } catch {
    return false;
  }
}

if (!(await ours(url))) {
  console.log('El servidor de este proyecto no está en', url, '→ arrancando uno temporal…');
  server = await createServer({ root, configFile: path.join(root, 'vite.config.js'), server: { port: 5174, host: '127.0.0.1', strictPort: false }, logLevel: 'error' });
  await server.listen();
  url = server.resolvedUrls.local[0];
}

const browser = await launchBrowser();
const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });

const errors = [];
const warnings = [];
page.on('console', (msg) => {
  if (msg.type() === 'error') errors.push(`[console.error] ${msg.text()}`);
  else if (msg.type() === 'warning') warnings.push(`[console.warn] ${msg.text()}`);
});
page.on('pageerror', (err) => errors.push(`[pageerror] ${err.message}`));
page.on('requestfailed', (req) => errors.push(`[requestfailed] ${req.url()} ${req.failure()?.errorText}`));
page.on('response', (res) => {
  if (res.status() >= 400) errors.push(`[http ${res.status()}] ${res.url()}`);
});

// El check nunca escribe el plano guardado del usuario: los POST al editor se responden aquí.
const posts = [];
await page.route('**/__plan**', (route) => {
  const req = route.request();
  if (req.method() !== 'POST') return route.continue();
  posts.push({ url: req.url(), snapshot: req.headers()['x-snapshot'] === '1' });
  return route.fulfill({ status: 200, contentType: 'application/json', body: '{"ok":true}' });
});

const shots = [];
try {
  await page.goto(url, { waitUntil: 'networkidle', timeout: 30000 });
  await page.waitForTimeout(800);

  // Vista 1: plano 2D
  const planBtn = page.locator('[data-view="plan"]');
  if (await planBtn.count()) await planBtn.first().click();
  await page.waitForTimeout(600);
  const planShot = path.join(outDir, 'check-plano.png');
  await page.screenshot({ path: planShot });
  shots.push(planShot);

  // Vista 1b: editor — seleccionar el ambiente más grande, arrastrar su pared derecha y deshacer
  let sala = null, best = 0;
  for (const loc of await page.locator('.room:not(.ajeno) .room-fill').all()) {
    const b = await loc.boundingBox();
    if (b && b.width * b.height > best) { best = b.width * b.height; sala = loc; }
  }
  if (sala) {
    const sb = await sala.boundingBox();
    await page.mouse.click(sb.x + sb.width * 0.5, sb.y + sb.height * 0.8);
    await page.waitForTimeout(300);
    const wIn = page.locator('[data-in="w"]');
    const before = await wIn.inputValue();
    const grip = page.locator('.h-grip[data-side="e"]').first();
    const gb = await grip.boundingBox();
    const gx = gb.x + gb.width / 2, gy = gb.y + gb.height / 2;
    await page.mouse.move(gx, gy);
    await page.mouse.down();
    await page.mouse.move(gx + 34, gy, { steps: 8 });
    await page.mouse.up();
    await page.waitForTimeout(300);
    const after = await wIn.inputValue();
    const editShot = path.join(outDir, 'check-plano-edicion.png');
    await page.screenshot({ path: editShot });
    shots.push(editShot);
    await page.keyboard.press('Control+z');
    await page.waitForTimeout(200);
    const undone = await page.locator('[data-in="w"]').inputValue();
    console.log(`Editor: ancho del ambiente más grande ${before} → ${after} m al arrastrar · tras deshacer ${undone} m`);
    if (before === after) warnings.push('[check] arrastrar la pared derecha del ambiente más grande no cambió su ancho (¿pared bloqueada?)');
    if (undone !== before) errors.push('[check] deshacer no restauró el ancho del ambiente');
  }

  // Guardado: autoguardado tras editar + botón Guardar (POST interceptados, el archivo no se toca)
  await page.waitForTimeout(900);
  const autoPosts = posts.length;
  await page.click('#btn-save');
  await page.waitForTimeout(500);
  const manual = posts.filter((p) => p.snapshot).length;
  const status = await page.locator('#save-status').innerText();
  console.log(`Guardado: ${autoPosts} autoguardado(s) · botón Guardar → ${manual} con copia · estado "${status}"`);
  if (!autoPosts) errors.push('[check] el autoguardado no envió el plano');
  if (!manual) errors.push('[check] el botón Guardar no envió el plano');
  if (!status.includes('Guardado')) errors.push(`[check] estado de guardado inesperado: ${status}`);

  // Empotrados (closet, muro colgante…) dibujados en el plano
  const nFx = await page.locator('[data-fx]').count();
  console.log(`Empotrados en el plano: ${nFx}`);

  // Vista 2: modelo 3D generado desde el plano
  const shoot = async (name) => {
    const p = path.join(outDir, name);
    await page.screenshot({ path: p });
    shots.push(p);
  };
  await page.locator('[data-view="3d"]').click();
  await page.waitForTimeout(2500);
  const st3d = (await page.locator('#three-panel .status-3d').innerText()).trim();
  console.log(`3D: ${st3d}`);
  if (!st3d.includes('Al día')) errors.push(`[check] el 3D no quedó generado: "${st3d}"`);
  await shoot('check-3d.png');

  // Vista 3: dentro de los ambientes (con techos). Por defecto solo el primero;
  // con "npm run check -- --ambientes" una captura por ambiente (para compararlas con las fotos).
  const all = process.argv.includes('--ambientes');
  const roomBtns = await page.locator('#room-buttons button').all();
  for (const b of all ? roomBtns : roomBtns.slice(0, 1)) {
    const id = await b.getAttribute('data-room');
    await b.click();
    await page.waitForTimeout(1600);
    await shoot(all ? `check-3d-${id}.png` : 'check-3d-interior.png');
  }
  // vistas de planta y fachada
  for (const cam of ['planta', 'fachada']) {
    await page.locator(`#three-panel [data-cam="${cam}"]`).click();
    await page.waitForTimeout(1600);
    await shoot(`check-3d-${cam}.png`);
  }

  // Vista 4: 2D + 3D lado a lado
  await page.locator('[data-view="split"]').click();
  await page.waitForTimeout(2000);
  await shoot('check-2d3d.png');
} catch (e) {
  errors.push(`[check] ${e.message}`);
}

await browser.close();
if (server) await server.close();

console.log('\nCapturas:');
for (const s of shots) console.log('  ' + s);
if (warnings.length) {
  console.log(`\nAdvertencias (${warnings.length}):`);
  for (const w of warnings) console.log('  ' + w);
}
console.log(`\nErrores (${errors.length}):`);
for (const e of errors) console.log('  ' + e);
if (!errors.length) console.log('  ninguno ✔');
process.exit(errors.length ? 1 : 0);
