import { expect, test, type Page } from '@playwright/test';
import { PerspectiveCamera, Vector3 } from 'three';
import type { PieceId } from '../../src/core/types';

const canvasName = /tablero 3d de 68/i;

async function sceneSnapshot(page: Page) {
  return page.evaluate(() => window.chaos!.snapshot());
}

async function project(page: Page, point: { x: number; y: number; z: number }) {
  const snapshot = await sceneSnapshot(page);
  const canvas = (await page.getByRole('img', { name: canvasName }).boundingBox())!;
  const camera = new PerspectiveCamera(45, canvas.width / canvas.height, 0.1, 240);
  camera.position.copy(snapshot.camera.position);
  camera.lookAt(0, 0, 0);
  camera.updateMatrixWorld();
  const projected = new Vector3(point.x, point.y, point.z).project(camera);
  return {
    x: canvas.x + (projected.x + 1) * canvas.width / 2,
    y: canvas.y + (1 - projected.y) * canvas.height / 2,
  };
}

async function pawnAt(page: Page, id: PieceId) {
  const { position } = (await sceneSnapshot(page)).pieces.find((piece) => piece.id === id)!;
  return position;
}

test('tira con el teclado, saca una ficha por raycast y verifica un avance nodo por nodo', async ({ page }) => {
  await page.goto('/?seed=3');
  await expect(page.getByText('WebGL activo')).toBeVisible();
  expect((await sceneSnapshot(page)).pieces).toHaveLength(16);
  await page.getByRole('button', { name: 'Cenital' }).click();
  await page.getByRole('heading', { name: 'Parchís Chaos', exact: true }).click();
  await page.keyboard.press('Space');
  await expect(page.getByRole('status').filter({ hasText: 'Elige una ficha iluminada' })).toBeVisible();
  const rolled = await sceneSnapshot(page);
  expect(rolled.game).toMatchObject({ phase: 'SELECT_MOVE', dice: 5 });
  expect(rolled.dieFace).toBe(5);

  const home = await pawnAt(page, 'red:0');
  const pawn = await project(page, { ...home, y: home.y + 0.72 });
  await page.mouse.click(pawn.x, pawn.y);
  await expect(page.getByRole('button', { name: 'Ficha 1, Casa' })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('button', { name: 'Mover ficha' })).toBeEnabled();

  await page.evaluate(() => window.chaos!.adelantar(0));
  const destination = await project(page, { x: -8.5, y: 0.29, z: -8.5 });
  await page.mouse.click(destination.x, destination.y);
  expect((await sceneSnapshot(page)).game.players[0]!.pieces[0]!.progress).toBe(0);
  expect(await pawnAt(page, 'red:0')).toEqual(home);
  await expect(page.getByRole('button', { name: /tirar dado/i })).toBeDisabled();

  await page.evaluate(() => window.chaos!.adelantar(250));
  const start = await pawnAt(page, 'red:0');
  expect(start.x).toBeCloseTo(-8.5);
  expect(start.z).toBeCloseTo(-8.5);
  await expect(page.locator('.turn-color')).toHaveText('Amarillo');

  const roll = page.getByRole('button', { name: /tirar dado/i });
  for (let turn = 0; turn < 4; turn += 1) await roll.click();
  await expect(page.getByRole('button', { name: 'Ficha 1, Casilla 0' })).toBeEnabled();
  await page.getByRole('button', { name: 'Ficha 1, Casilla 0' }).click();
  await page.getByRole('button', { name: 'Mover ficha' }).click();
  expect((await sceneSnapshot(page)).game.players[0]!.pieces[0]!.progress).toBe(5);

  await page.evaluate(() => window.chaos!.adelantar(165));
  const firstStep = await pawnAt(page, 'red:0');
  expect(firstStep.x).toBeCloseTo(-7.5);
  expect(firstStep.z).toBeCloseTo(-8.5);
  await page.evaluate(() => window.chaos!.adelantar(660));
  const lastStep = await pawnAt(page, 'red:0');
  expect(lastStep.x).toBeCloseTo(-3.5);
  expect(lastStep.z).toBeCloseTo(-8.5);
  expect((await sceneSnapshot(page)).moving).toBeNull();
});

test('pasa al color siguiente al tirar sin movimientos posibles', async ({ page }) => {
  await page.goto('/?seed=1');
  await expect(page.getByText('WebGL activo')).toBeVisible();
  await page.getByRole('button', { name: /tirar dado/i }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Rojo sacó un 2 y pasa turno.' })).toBeVisible();
  await expect(page.locator('.turn-color')).toHaveText('Amarillo');
  expect((await sceneSnapshot(page)).game).toMatchObject({ currentSeat: 1, phase: 'PRE_ROLL', revision: 1 });
});

test.describe('controles táctiles', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

  test('selecciona la ficha 3D con un toque y confirma con el HUD', async ({ page }) => {
    await page.goto('/?seed=3');
    await expect(page.getByText('WebGL activo')).toBeVisible();
    await page.getByRole('button', { name: 'Cenital' }).tap();
    await page.getByRole('button', { name: /tirar dado/i }).tap();
    const canvas = page.getByRole('img', { name: canvasName });
    await canvas.scrollIntoViewIfNeeded();
    const world = await pawnAt(page, 'red:0');
    const pawn = await project(page, { ...world, y: world.y + 0.72 });
    await page.touchscreen.tap(pawn.x, pawn.y);
    await expect(page.getByRole('button', { name: 'Ficha 1, Casa' })).toHaveAttribute('aria-pressed', 'true');
    await page.getByRole('button', { name: 'Mover ficha' }).tap();
    await expect(page.locator('.turn-color')).toHaveText('Amarillo');
    expect((await sceneSnapshot(page)).game.players[0]!.pieces[0]!.progress).toBe(0);
  });
});
