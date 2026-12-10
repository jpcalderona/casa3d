// npm run fotos -- <carpeta con fotos y videos> [--max 1600] [--cada 3]
//
// Prepara las fotos de la propiedad para revisarlas:
//   - convierte HEIC/HEIF (iPhone) a JPG y reduce todo a --max px de lado (1600 por defecto)
//   - de cada video (mp4, mov, webm) saca un cuadro cada --cada segundos (3 por defecto, hasta 24 por video)
//   - arma hojas de contacto (_hoja-01.jpg, …) con 12 miniaturas rotuladas, para ver muchas fotos de una vez
// Todo queda en fotos/vistas/ (los originales no se tocan). Usa el Chrome o Edge instalado.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { spawnSync } from 'node:child_process';
import { launchBrowser } from './navegador.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const opt = (k, d) => { const i = args.indexOf(k); return i >= 0 ? Number(args[i + 1]) : d; };
const MAX = opt('--max', 1600);
const EVERY = opt('--cada', 3);
const srcDir = args.find((a, i) => !a.startsWith('--') && !['--max', '--cada'].includes(args[i - 1]));
if (!srcDir) {
  console.log('Uso: npm run fotos -- <carpeta con fotos y videos> [--max 1600] [--cada 3]');
  process.exit(1);
}
const SRC = path.resolve(process.cwd(), srcDir);
const OUT = path.join(root, 'fotos', 'vistas');
fs.mkdirSync(OUT, { recursive: true });

const IMG = ['.jpg', '.jpeg', '.png', '.webp', '.gif', '.bmp'];
const HEIC = ['.heic', '.heif'];
const VID = ['.mp4', '.mov', '.m4v', '.webm'];
const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]));
const files = walk(SRC).filter((f) => [...IMG, ...HEIC, ...VID].includes(path.extname(f).toLowerCase())).sort();
if (!files.length) { console.log(`No hay fotos ni videos en ${SRC}`); process.exit(1); }

// nombre de salida único y legible (incluye la subcarpeta si la hay)
const outName = (f, suffix = '') => {
  const rel = path.relative(SRC, f).replace(/\.[^.]+$/, '').replace(/[\\/]+/g, '__').replace(/[^\w\-.áéíóúñÁÉÍÓÚÑ]+/g, '_');
  return `${rel}${suffix}.jpg`;
};

const browser = await launchBrowser();
const page = await browser.newPage();
await page.setContent('<html><body></body></html>');

// Reduce una imagen (como data URL) dentro del navegador y devuelve JPEG en base64 (respeta la orientación EXIF)
async function shrink(dataUrl, max) {
  return page.evaluate(async ({ dataUrl, max }) => {
    const img = new Image();
    img.src = dataUrl;
    await img.decode();
    const k = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
    const c = document.createElement('canvas');
    c.width = Math.round(img.naturalWidth * k);
    c.height = Math.round(img.naturalHeight * k);
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    return { b64: c.toDataURL('image/jpeg', 0.85).split(',')[1], w: c.width, h: c.height };
  }, { dataUrl, max });
}

// Cuadros de un video con ffmpeg; devuelve cuántos salieron, o -1 si no hay ffmpeg o falló
function viaFfmpeg(f) {
  if (spawnSync('ffmpeg', ['-version']).status !== 0) return -1;
  const base = outName(f).replace(/\.jpg$/, '');
  const scale = `scale='if(gt(iw,ih),min(${MAX},iw),-2)':'if(gt(iw,ih),-2,min(${MAX},ih))'`;
  const r = spawnSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-i', f, '-vf', `fps=1/${EVERY},${scale}`,
    '-frames:v', '24', '-q:v', '4', path.join(OUT, `${base}-f%02d.jpg`)]);
  if (r.status !== 0) return -1;
  const names = fs.readdirSync(OUT).filter((n) => n.startsWith(`${base}-f`) && n.endsWith('.jpg')).sort();
  made.push(...names);
  return names.length;
}

const made = [];
let heicConvert = null;
for (const f of files) {
  const ext = path.extname(f).toLowerCase();
  try {
    if (VID.includes(ext)) {
      const vp = await browser.newPage();
      await vp.goto(pathToFileURL(f).href, { timeout: 20000 });
      const frames = await vp.evaluate(async ({ every, max }) => {
        const v = document.querySelector('video');
        if (!v) return { error: 'el navegador no abre este video' };
        v.muted = true;
        await new Promise((ok, ko) => {
          if (v.readyState >= 1) ok();
          v.onloadedmetadata = ok;
          v.onerror = () => ko(new Error('formato de video no soportado por el navegador'));
          setTimeout(() => ko(new Error('el video no cargó')), 15000);
        });
        if (!v.videoWidth) return { error: 'formato de video no soportado por el navegador' };
        const out = [];
        const k = Math.min(1, max / Math.max(v.videoWidth, v.videoHeight));
        const c = document.createElement('canvas');
        c.width = Math.round(v.videoWidth * k);
        c.height = Math.round(v.videoHeight * k);
        const n = Math.min(24, Math.max(1, Math.floor(v.duration / every)));
        for (let i = 0; i < n; i++) {
          const t = Math.min(v.duration - 0.05, i * every + 0.5);
          await new Promise((ok) => { v.onseeked = ok; v.currentTime = t; setTimeout(ok, 4000); });
          c.getContext('2d').drawImage(v, 0, 0, c.width, c.height);
          out.push({ t, b64: c.toDataURL('image/jpeg', 0.85).split(',')[1] });
        }
        return { frames: out };
      }, { every: EVERY, max: MAX });
      await vp.close();
      if (frames.error) {
        // videos HEVC (iPhone) u otros formatos que el navegador no abre: ffmpeg, si está instalado
        const n = viaFfmpeg(f);
        if (n < 0) throw new Error(`${frames.error}. Instala ffmpeg (https://ffmpeg.org) o exporta el video en formato "Más compatible" (H.264)`);
        console.log(`  ✓ ${path.relative(SRC, f)} → ${n} cuadros (ffmpeg)`);
        continue;
      }
      for (const fr of frames.frames) {
        const name = outName(f, `-t${String(Math.round(fr.t)).padStart(3, '0')}s`);
        fs.writeFileSync(path.join(OUT, name), Buffer.from(fr.b64, 'base64'));
        made.push(name);
      }
      console.log(`  ✓ ${path.relative(SRC, f)} → ${frames.frames.length} cuadros`);
      continue;
    }
    let buf = fs.readFileSync(f);
    let mime = ext === '.png' ? 'image/png' : ext === '.webp' ? 'image/webp' : ext === '.gif' ? 'image/gif' : ext === '.bmp' ? 'image/bmp' : 'image/jpeg';
    if (HEIC.includes(ext)) {
      heicConvert ||= (await import('heic-convert')).default;
      buf = Buffer.from(await heicConvert({ buffer: buf, format: 'JPEG', quality: 0.9 }));
      mime = 'image/jpeg';
    }
    const r = await shrink(`data:${mime};base64,${buf.toString('base64')}`, MAX);
    const name = outName(f);
    fs.writeFileSync(path.join(OUT, name), Buffer.from(r.b64, 'base64'));
    made.push(name);
    console.log(`  ✓ ${path.relative(SRC, f)} → ${name} (${r.w}×${r.h})`);
  } catch (e) {
    console.log(`  ⚠ ${path.relative(SRC, f)}: ${String(e.message).split('\n')[0]}`);
  }
}

// Hojas de contacto: 12 miniaturas por hoja (4 × 3), con el nombre de cada foto
for (const old of fs.readdirSync(OUT).filter((n) => /^_hoja-\d+\.jpg$/.test(n))) fs.rmSync(path.join(OUT, old));
const sheets = [];
for (let i = 0; i < made.length; i += 12) {
  const group = made.slice(i, i + 12);
  const cells = await Promise.all(group.map(async (n) => {
    const r = await shrink(`data:image/jpeg;base64,${fs.readFileSync(path.join(OUT, n)).toString('base64')}`, 480);
    return `<figure><img src="data:image/jpeg;base64,${r.b64}"/><figcaption>${n.replace(/\.jpg$/, '')}</figcaption></figure>`;
  }));
  await page.setViewportSize({ width: 1960, height: 200 }); // la captura de página completa toma el alto real
  await page.setContent(`<html><body style="margin:0;background:#fff;font:15px system-ui,sans-serif">
    <div style="display:grid;grid-template-columns:repeat(4,480px);gap:8px;padding:8px">${cells.join('')}</div>
    <style>figure{margin:0;background:#eee}img{width:480px;height:360px;object-fit:contain;display:block;background:#222}
    figcaption{padding:4px 6px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}</style></body></html>`);
  const name = `_hoja-${String(i / 12 + 1).padStart(2, '0')}.jpg`;
  await page.screenshot({ path: path.join(OUT, name), fullPage: true, type: 'jpeg', quality: 80 });
  sheets.push(name);
}
await browser.close();

console.log(`\n${made.length} imágenes en ${path.relative(process.cwd(), OUT) || OUT}`);
console.log(`Hojas de contacto: ${sheets.join(', ') || 'ninguna'}`);
