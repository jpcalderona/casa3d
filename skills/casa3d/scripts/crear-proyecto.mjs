#!/usr/bin/env node
// Crea un proyecto de plano 2D + 3D a partir de la plantilla de la skill casa3d, o actualiza su código.
//
//   node crear-proyecto.mjs <carpeta> [--nombre "Casa de Ana"] [--fotos <carpeta con croquis/fotos/videos>]
//   node crear-proyecto.mjs <carpeta> --actualizar
//
// Crear: copia la plantilla sin pisar archivos que ya existan, pone el nombre del proyecto en package.json
//        y, con --fotos, copia el croquis, las fotos y los videos a fotos/originales/ (los originales no se tocan).
// Actualizar: reemplaza solo el código (src/, scripts/, index.html, vite.config.js, lanzadores) por el de la
//        plantilla. Nunca toca data/ (el plano y su historial), fotos/ ni src/migrations.js (cambios propios del proyecto).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const TEMPLATE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'assets', 'plantilla');
const args = process.argv.slice(2);
const flag = (k) => args.includes(k);
const val = (k) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : undefined; };
const dest = args.find((a, i) => !a.startsWith('--') && !['--nombre', '--fotos'].includes(args[i - 1]));
if (!dest) {
  console.log('Uso: node crear-proyecto.mjs <carpeta> [--nombre "Casa de Ana"] [--fotos <carpeta>] | --actualizar');
  process.exit(1);
}
const DEST = path.resolve(process.cwd(), dest);
const slug = (s) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'mi-casa';

const walk = (d, base = d) => fs.readdirSync(d, { withFileTypes: true })
  .flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name), base) : [path.relative(base, path.join(d, e.name))]));
const target = (rel) => path.join(DEST, rel === 'gitignore.txt' ? '.gitignore' : rel);
const copy = (rel) => {
  fs.mkdirSync(path.dirname(target(rel)), { recursive: true });
  fs.copyFileSync(path.join(TEMPLATE, rel), target(rel));
  if (/\.(sh|command)$/.test(rel) && process.platform !== 'win32') fs.chmodSync(target(rel), 0o755);
};

if (flag('--actualizar')) {
  if (!fs.existsSync(path.join(DEST, 'package.json'))) {
    console.log(`✖ ${DEST} no parece un proyecto casa3d (no tiene package.json).`);
    process.exit(1);
  }
  const CODE = /^(src[\\/]|scripts[\\/]|index\.html$|vite\.config\.js$|Iniciar servidor\.(cmd|command)$|iniciar-servidor\.sh$)/;
  const KEEP = /^src[\\/]migrations\.js$/;
  const changed = [];
  for (const rel of walk(TEMPLATE)) {
    if (!CODE.test(rel) || (KEEP.test(rel) && fs.existsSync(target(rel)))) continue;
    const before = fs.existsSync(target(rel)) ? fs.readFileSync(target(rel)) : null;
    if (before && before.equals(fs.readFileSync(path.join(TEMPLATE, rel)))) continue;
    copy(rel);
    changed.push(rel);
  }
  // package.json: conserva el nombre y agrega scripts y dependencias nuevas de la plantilla
  const pkgPath = path.join(DEST, 'package.json');
  const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
  const tpl = JSON.parse(fs.readFileSync(path.join(TEMPLATE, 'package.json'), 'utf8'));
  const merged = { ...pkg, scripts: { ...pkg.scripts, ...tpl.scripts }, dependencies: { ...pkg.dependencies, ...tpl.dependencies }, devDependencies: { ...pkg.devDependencies, ...tpl.devDependencies } };
  if (JSON.stringify(merged) !== JSON.stringify(pkg)) {
    fs.writeFileSync(pkgPath, JSON.stringify(merged, null, 2) + '\n');
    changed.push('package.json (scripts y dependencias)');
  }
  console.log(changed.length ? `✓ Código actualizado (${changed.length}):\n  ${changed.join('\n  ')}` : '✓ El código ya estaba al día.');
  console.log('No se tocaron data/, fotos/ ni src/migrations.js. Si cambió package.json, ejecuta npm install.');
  process.exit(0);
}

if (fs.existsSync(path.join(DEST, 'src', 'plan-model.js'))) {
  console.log(`✖ ${DEST} ya tiene un proyecto casa3d. Para traer el código nuevo usa --actualizar.`);
  process.exit(1);
}
fs.mkdirSync(DEST, { recursive: true });
const skipped = [];
for (const rel of walk(TEMPLATE)) {
  if (fs.existsSync(target(rel))) { skipped.push(rel); continue; }
  copy(rel);
}
const name = val('--nombre') || path.basename(DEST);
const pkgPath = path.join(DEST, 'package.json');
const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
pkg.name = slug(name);
fs.writeFileSync(pkgPath, JSON.stringify(pkg, null, 2) + '\n');

let nFotos = 0;
const fotos = val('--fotos');
if (fotos) {
  const SRC = path.resolve(process.cwd(), fotos);
  const OUT = path.join(DEST, 'fotos', 'originales');
  for (const rel of walk(SRC)) {
    const to = path.join(OUT, rel);
    if (fs.existsSync(to)) continue;
    fs.mkdirSync(path.dirname(to), { recursive: true });
    fs.copyFileSync(path.join(SRC, rel), to);
    nFotos++;
  }
}

console.log(`✓ Proyecto creado en ${DEST} (id "${pkg.name}")`);
if (skipped.length) console.log(`  Se conservaron archivos que ya existían: ${skipped.join(', ')}`);
if (fotos) console.log(`  ${nFotos} archivo(s) copiados a fotos/originales/`);
console.log(`\nSiguiente:\n  cd "${DEST}"\n  npm install`);
