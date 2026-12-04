import { mkdir } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { chromium } from '@playwright/test';
import { createServer } from 'vite';

const args = process.argv.slice(2);
const topDown = args.includes('--cenital');
const final = args.includes('--final');
const file = final ? 'sesion-05-local-final.png' : topDown ? 'sesion-05-local-cenital.png' : 'sesion-05-local.png';
const destination = resolve(args.find((arg) => !arg.startsWith('--')) ?? `docs/evidencias/${file}`);
const server = await createServer({
  server: { host: '127.0.0.1', port: 0 },
});

let browser;
try {
  await server.listen();
  const address = server.httpServer?.address();
  if (!address || typeof address === 'string') throw new Error('Vite no anunció un puerto HTTP.');

  browser = await chromium.launch({
    executablePath: process.env.CHAOS_CHROMIUM_PATH,
    args: ['--enable-unsafe-swiftshader'],
  });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
  await page.goto(`http://127.0.0.1:${address.port}/?seed=3`);
  await page.getByText('WebGL activo').waitFor();
  await page.evaluate(() => window.chaos.adelantar(0));
  await page.getByRole('button', { name: 'Jugar contra IA' }).click();
  await page.evaluate(() => window.chaos.adelantar(3000));
  if (topDown) {
    await page.getByRole('button', { name: 'Cenital' }).click();
  } else if (!final) {
    await page.keyboard.press('F3');
  }
  await page.getByRole('button', { name: /tirar dado/i }).click();
  await page.evaluate(() => window.chaos.adelantar(1050));
  await page.getByRole('button', { name: 'Ficha 1, Casa' }).click();
  if (final) {
    await page.getByRole('button', { name: 'Mover ficha' }).click();
    await page.evaluate(() => window.chaos.adelantar(240_000_000));
    await page.getByRole('heading', { name: /^Gana / }).waitFor();
  }
  await page.waitForFunction(() => window.chaos?.snapshot().fps > 0);

  const evidence = await page.evaluate(() => {
    const gl = document.querySelector('.viewport canvas').getContext('webgl2');
    const rendererInfo = gl.getExtension('WEBGL_debug_renderer_info');
    return {
      ...window.chaos.snapshot(),
      gpu: rendererInfo ? gl.getParameter(rendererInfo.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER),
    };
  });

  await mkdir(dirname(destination), { recursive: true });
  await page.screenshot({ path: destination, fullPage: true });
  const { game, pieces, selected, dieFace, ...metrics } = evidence;
  console.log(JSON.stringify({
    destination, browser: browser.version(), ...metrics,
    pieceCount: pieces.length, selected, dieFace,
    revision: game.revision, phase: game.phase, seed: game.seed,
    winner: game.winner, rounds: game.round, stats: game.stats,
  }, null, 2));
} finally {
  try {
    await browser?.close();
  } finally {
    await server.close();
  }
}
