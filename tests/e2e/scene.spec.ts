import { expect, test } from '@playwright/test';

test('renderiza en 3D y actualiza los contadores de F3', async ({ page }) => {
  const pageErrors: string[] = [];
  page.on('pageerror', (error) => pageErrors.push(error.message));
  await page.goto('/');
  await expect(page.getByText('WebGL activo')).toBeVisible();

  const diagnostics = page.getByRole('complementary', { name: 'Diagnóstico del render' });
  await expect(diagnostics).toBeHidden();
  await page.keyboard.press('F3');
  await expect(diagnostics).toBeVisible();

  await expect(page.locator('[data-metric="fps"]')).toHaveText(/^[1-9]\d*$/);
  const initial = await page.evaluate(() => window.chaos!.snapshot());
  expect(initial.calls).toBeGreaterThan(0);
  expect(initial.triangles).toBeGreaterThan(0);
  await expect.poll(() => page.evaluate(() => window.chaos!.snapshot().frames)).toBeGreaterThan(initial.frames);
  expect(initial.board).toEqual({ common: 68, corridors: 28, homes: 4 });
  expect(initial.camera.framed).toBe(true);
  await page.getByText('Leyenda del tablero', { exact: true }).click();
  await expect(page.getByText('0 → 67', { exact: true })).toBeVisible();
  await expect(page.getByText('17 → 16', { exact: true })).toBeVisible();
  await expect(page.getByText('34 → 33', { exact: true })).toBeVisible();
  await expect(page.getByText('51 → 50', { exact: true })).toBeVisible();

  await page.keyboard.press('F3');
  await expect(diagnostics).toBeHidden();
  expect(pageErrors).toEqual([]);
});

test('orbita, amplía y vuelve a encuadrar el tablero desde el teclado', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByText('WebGL activo')).toBeVisible();
  await page.evaluate(() => window.chaos!.adelantar(0));
  await page.getByRole('button', { name: 'Jugar contra IA' }).click();
  await page.evaluate(() => window.chaos!.adelantar(3000));
  const canvas = page.getByRole('img', { name: /tablero 3d de 68/i });
  const initial = await page.evaluate(() => window.chaos!.snapshot().camera);
  const referenceImage = await canvas.screenshot({ scale: 'css' });
  const bounds = (await canvas.boundingBox())!;
  const centerX = bounds.x + bounds.width / 2;
  const centerY = bounds.y + bounds.height / 2;

  await page.mouse.move(centerX, centerY);
  await page.mouse.down();
  await page.mouse.move(centerX + 106, centerY, { steps: 6 });
  await page.mouse.up();
  await expect.poll(() => page.evaluate(() => window.chaos!.snapshot().camera.position))
    .not.toEqual(initial.position);
  expect((await canvas.screenshot({ scale: 'css' })).equals(referenceImage)).toBe(false);

  const distance = () => page.evaluate(() => {
    const { x, y, z } = window.chaos!.snapshot().camera.position;
    return Math.hypot(x, y, z);
  });
  const distanceBeforeZoom = await distance();
  await page.mouse.wheel(0, 500);
  await expect.poll(distance).toBeGreaterThan(distanceBeforeZoom);
  const zoomedOut = await distance();
  await page.mouse.wheel(0, -1000);
  await expect.poll(distance).toBeLessThan(zoomedOut);
  expect(await page.evaluate(() => window.chaos!.snapshot().camera.framed)).toBe(true);

  await page.keyboard.press('r');
  const recentered = await page.evaluate(() => window.chaos!.snapshot().camera.position);
  expect(recentered.x).toBeCloseTo(initial.position.x);
  expect(recentered.y).toBeCloseTo(initial.position.y);
  expect(recentered.z).toBeCloseTo(initial.position.z);
});

test('mantiene el reloj virtual disponible durante la inspección del tablero', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByText('WebGL activo')).toBeVisible();
  const previous = await page.evaluate(() => window.chaos!.adelantar(0));
  const next = await page.evaluate(() => window.chaos!.adelantar(1000));

  expect(next.elapsedMs).toBe(previous.elapsedMs + 1000);
  expect(next.camera).toEqual(previous.camera);
  await expect.poll(() => page.evaluate(() => window.chaos!.snapshot().frames)).toBeGreaterThan(next.frames);
  expect(await page.evaluate(() => window.chaos!.snapshot().elapsedMs)).toBe(next.elapsedMs);
});

test.describe('ventana estrecha y tacto', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

  test('encuadra la vista cenital y opera los botones con tacto', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByText('WebGL activo')).toBeVisible();
    const canvas = page.getByRole('img', { name: /tablero 3d de 68/i });
    const button = page.getByRole('button', { name: /diagnóstico/i });
    const initialSize = await canvas.boundingBox();
    expect(initialSize?.width).toBeLessThan(390);
    expect((await button.boundingBox())?.height).toBeGreaterThanOrEqual(44);
    await button.tap();
    await expect(button).toHaveAttribute('aria-expanded', 'true');
    await button.tap();
    await expect(button).toHaveAttribute('aria-expanded', 'false');

    const top = page.getByRole('button', { name: 'Cenital' });
    await top.tap();
    await expect(top).toHaveAttribute('aria-pressed', 'true');
    await expect.poll(() => page.evaluate(() => window.chaos!.snapshot().camera.view)).toBe('top');
    expect(await page.evaluate(() => window.chaos!.snapshot().camera.framed)).toBe(true);

    await page.setViewportSize({ width: 1000, height: 650 });
    await expect.poll(() => page.evaluate(() => window.chaos!.snapshot().viewport.width)).toBeGreaterThan(600);
    expect((await canvas.boundingBox())?.width).toBeGreaterThan(600);
    expect(await page.evaluate(() => window.chaos!.snapshot().camera.framed)).toBe(true);

    await page.getByRole('button', { name: /recentrar/i }).tap();
    await expect(top).toHaveAttribute('aria-pressed', 'false');
    await expect.poll(() => page.evaluate(() => window.chaos!.snapshot().camera.view)).toBe('perspective');
  });
});
