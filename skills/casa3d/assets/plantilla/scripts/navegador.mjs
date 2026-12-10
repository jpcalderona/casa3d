// Abre un navegador invisible para las revisiones (check.mjs) y para preparar fotos (preparar-fotos.mjs).
// Usa el Chrome o el Edge que ya están instalados: no descarga navegadores.
import { chromium } from 'playwright-core';

const ARGS = ['--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--ignore-gpu-blocklist'];

export async function launchBrowser() {
  const tried = [];
  for (const channel of ['chrome', 'msedge', undefined]) {
    try {
      return await chromium.launch({ channel, headless: true, args: ARGS });
    } catch (e) {
      tried.push(`${channel || 'chromium de Playwright'}: ${String(e.message).split('\n')[0]}`);
    }
  }
  throw new Error(
    'No se encontró un navegador. Instala Google Chrome (o Microsoft Edge), o ejecuta: npx playwright install chromium\n  '
    + tried.join('\n  '),
  );
}
