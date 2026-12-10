// Texturas procedurales (canvas) para pisos y enchapes. Sin archivos externos.
import * as THREE from 'three';

function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function shade(hex, amt) {
  const c = new THREE.Color(hex);
  const hsl = {};
  c.getHSL(hsl);
  c.setHSL(hsl.h, hsl.s, Math.min(1, Math.max(0, hsl.l + amt)));
  return `#${c.getHexString()}`;
}

function makeTex(canvas, meters) {
  const t = new THREE.CanvasTexture(canvas);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  t.userData.meters = meters; // tamaño físico que representa el lienzo
  return t;
}

// Porcelanato imitación madera: tablas de 0.20 × 1.20 m trabadas
function planks({ base, vary = 0.06, seed = 1, rustic = false }) {
  const px = 512;
  const meters = 1.2;
  const cv = document.createElement('canvas');
  cv.width = cv.height = px;
  const g = cv.getContext('2d');
  const R = rng(seed);
  const rows = 6;
  const rh = px / rows;
  const offsets = [0, 0.5, 0.25, 0.75, 0.12, 0.62];
  for (let r = 0; r < rows; r++) {
    const off = offsets[r] * px;
    for (let k = -1; k < 2; k++) {
      const x0 = off + k * px;
      const col = shade(base, (R() - 0.5) * vary * 2);
      g.fillStyle = col;
      g.fillRect(x0, r * rh, px, rh);
      // vetas
      for (let i = 0; i < (rustic ? 26 : 14); i++) {
        g.strokeStyle = shade(base, (R() - 0.5) * (rustic ? 0.22 : 0.1));
        g.globalAlpha = rustic ? 0.55 : 0.35;
        g.lineWidth = rustic ? 1 + R() * 3 : 0.6 + R() * 1.2;
        const y = r * rh + R() * rh;
        g.beginPath();
        g.moveTo(x0, y);
        for (let x = 0; x <= px; x += 32) g.lineTo(x0 + x, y + Math.sin((x + R() * 20) / 40) * 2.2);
        g.stroke();
      }
      g.globalAlpha = 1;
    }
    // juntas
    g.fillStyle = shade(base, -0.18);
    g.fillRect(0, r * rh, px, 2);
    g.fillRect(off % px, r * rh, 2, rh);
  }
  return makeTex(cv, meters);
}

function tiles({ base, grout, size = 0.4, vary = 0.04, seed = 3, veins = false }) {
  const px = 512;
  const n = Math.max(1, Math.round(1.2 / size));
  const meters = n * size;
  const cv = document.createElement('canvas');
  cv.width = cv.height = px;
  const g = cv.getContext('2d');
  const R = rng(seed);
  const s = px / n;
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < n; j++) {
      g.fillStyle = shade(base, (R() - 0.5) * vary * 2);
      g.fillRect(i * s, j * s, s, s);
      if (veins) {
        g.strokeStyle = shade(base, 0.12);
        g.globalAlpha = 0.5;
        g.lineWidth = 1.5;
        g.beginPath();
        g.moveTo(i * s + R() * s, j * s);
        g.bezierCurveTo(i * s + R() * s, j * s + s * 0.3, i * s + R() * s, j * s + s * 0.7, i * s + R() * s, j * s + s);
        g.stroke();
        g.globalAlpha = 1;
      }
    }
  }
  g.fillStyle = grout || shade(base, -0.15);
  for (let i = 0; i <= n; i++) {
    g.fillRect(i * s - 1.5, 0, 3, px);
    g.fillRect(0, i * s - 1.5, px, 3);
  }
  return makeTex(cv, meters);
}

function stone() {
  const px = 512;
  const cv = document.createElement('canvas');
  cv.width = cv.height = px;
  const g = cv.getContext('2d');
  const R = rng(7);
  const palette = ['#8a7b6c', '#a39280', '#6f6257', '#b8a894', '#7c6e60', '#958676'];
  const rowH = px / 12;
  for (let r = 0; r < 12; r++) {
    let x = -R() * 80;
    while (x < px) {
      const w = 50 + R() * 90;
      g.fillStyle = palette[Math.floor(R() * palette.length)];
      g.fillRect(x, r * rowH, w - 3, rowH - 3);
      x += w;
    }
  }
  return makeTex(cv, 1.0);
}

function solid(color) {
  const cv = document.createElement('canvas');
  cv.width = cv.height = 64;
  const g = cv.getContext('2d');
  g.fillStyle = color;
  g.fillRect(0, 0, 64, 64);
  const R = rng(11);
  for (let i = 0; i < 300; i++) {
    g.fillStyle = shade(color, (R() - 0.5) * 0.08);
    g.fillRect(R() * 64, R() * 64, 2, 2);
  }
  return makeTex(cv, 1.0);
}

export function makeTextures() {
  return {
    woodGrey: planks({ base: '#8f8f8c', vary: 0.05, seed: 2 }),
    woodLight: planks({ base: '#b3b1ac', vary: 0.04, seed: 5 }),
    woodRustic: planks({ base: '#857a70', vary: 0.07, seed: 9, rustic: true }),
    woodDark: planks({ base: '#5f5d5a', vary: 0.05, seed: 4 }),
    terracotta: tiles({ base: '#8c3a28', grout: '#b88a7c', size: 0.4, veins: true }),
    terracottaWall: tiles({ base: '#8f3c2a', grout: '#a86a5a', size: 0.3, veins: true, seed: 12 }),
    beigeWall: tiles({ base: '#eee5d2', grout: '#d8ccb6', size: 0.3, veins: true, seed: 13 }),
    listello: tiles({ base: '#5c3b27', grout: '#c9a66b', size: 0.15, seed: 16 }),
    greyTile: tiles({ base: '#8e8d8b', size: 0.4, seed: 6 }),
    greyWall: tiles({ base: '#c9cbcd', grout: '#aeb0b2', size: 0.3, seed: 14 }),
    whiteTile: tiles({ base: '#f4f4f2', grout: '#dadad6', size: 0.3, seed: 15 }),
    cement: solid('#a9a59d'),
    stone: stone(),
    pasaje: tiles({ base: '#ddd3c2', grout: '#c9bca7', size: 0.6, seed: 21 }),
  };
}
