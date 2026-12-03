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
  await expect.poll(() => page.evaluate(() => window.chaos!.snapshot().cubeRotation.y))
    .toBeGreaterThan(initial.cubeRotation.y);

  await page.keyboard.press('F3');
  await expect(diagnostics).toBeHidden();
  expect(pageErrors).toEqual([]);
});

test('aplica el avance virtual y cambia los píxeles del cubo', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByText('WebGL activo')).toBeVisible();
  const canvas = page.getByRole('img', { name: /cubo amarillo/i });

  const previous = await page.evaluate(() => window.chaos!.adelantar(0));
  const referenceImage = await canvas.screenshot({ scale: 'css' });
  const next = await page.evaluate(() => window.chaos!.adelantar(1000));
  const rotatedImage = await canvas.screenshot({ scale: 'css' });

  expect(next.elapsedMs).toBe(previous.elapsedMs + 1000);
  expect(next.cubeRotation.y).toBeCloseTo(previous.cubeRotation.y + 0.64);
  expect(rotatedImage.equals(referenceImage)).toBe(false);
  await expect.poll(() => page.evaluate(() => window.chaos!.snapshot().frames)).toBeGreaterThan(next.frames);
  expect(await page.evaluate(() => window.chaos!.snapshot().elapsedMs)).toBe(next.elapsedMs);
});

test.describe('ventana estrecha y tacto', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

  test('redimensiona el lienzo y abre F3 desde el botón', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByText('WebGL activo')).toBeVisible();
    const canvas = page.getByRole('img', { name: /cubo amarillo/i });
    const button = page.getByRole('button', { name: /diagnóstico/i });
    const initialSize = await canvas.boundingBox();
    expect(initialSize?.width).toBeLessThan(390);
    expect((await button.boundingBox())?.height).toBeGreaterThanOrEqual(44);
    await button.tap();
    await expect(button).toHaveAttribute('aria-expanded', 'true');
    await button.tap();
    await expect(button).toHaveAttribute('aria-expanded', 'false');

    await page.setViewportSize({ width: 1000, height: 650 });
    await expect.poll(() => page.evaluate(() => window.chaos!.snapshot().viewport.width)).toBeGreaterThan(800);
    expect((await canvas.boundingBox())?.width).toBeGreaterThan(800);
  });
});
