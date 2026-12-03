import { mkdir } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { chromium } from '@playwright/test';
import { createServer } from 'vite';

const destination = resolve(process.argv[2] ?? 'docs/evidencias/sesion-01.png');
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
  await page.goto(`http://127.0.0.1:${address.port}/`);
  await page.getByText('WebGL activo').waitFor();
  await page.keyboard.press('F3');
  await page.waitForFunction(() => window.chaos?.snapshot().fps > 0);

  const evidence = await page.evaluate(() => {
    const gl = document.querySelector('canvas').getContext('webgl2');
    const rendererInfo = gl.getExtension('WEBGL_debug_renderer_info');
    return {
      ...window.chaos.snapshot(),
      gpu: rendererInfo ? gl.getParameter(rendererInfo.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER),
    };
  });

  await mkdir(dirname(destination), { recursive: true });
  await page.screenshot({ path: destination });
  console.log(JSON.stringify({ destination, browser: browser.version(), ...evidence }, null, 2));
} finally {
  try {
    await browser?.close();
  } finally {
    await server.close();
  }
}
