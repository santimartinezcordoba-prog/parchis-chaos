import { expect, test, type Page } from '@playwright/test';
import { PerspectiveCamera, Vector3 } from 'three';
import type { PieceId } from '../../src/core/types';

const canvasName = /tablero 3d de 68/i;

async function sceneSnapshot(page: Page) {
  return page.evaluate(() => window.chaos!.snapshot());
}

async function advance(page: Page, ms: number) {
  return page.evaluate((amount) => window.chaos!.adelantar(amount), ms);
}

async function advanceToNext(page: Page) {
  const snapshot = await sceneSnapshot(page);
  return advance(page, Math.max(0, snapshot.nextEventAt! - snapshot.elapsedMs) + 1);
}

async function start(page: Page, seed: number) {
  await page.goto(`/?seed=${seed}`);
  await expect(page.getByText('WebGL activo')).toBeVisible();
  await advance(page, 0);
  await page.getByRole('button', { name: 'Jugar contra IA' }).click();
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
  return (await sceneSnapshot(page)).pieces.find((piece) => piece.id === id)!.position;
}

test('arranca con cuenta atrás, usa Rapier y comprueba la salida y el avance por nodos', async ({ page }) => {
  await start(page, 3);
  const counting = page.getByRole('region', { name: 'Cuenta atrás' });
  await expect(counting).toContainText('3');
  await advance(page, 1000);
  await expect(counting).toContainText('2');
  await advance(page, 1000);
  await expect(counting).toContainText('1');
  await advance(page, 1000);
  await expect(counting).toBeHidden();
  expect((await sceneSnapshot(page)).game.players.map(({ kind }) => kind)).toEqual(['human', 'bot', 'bot', 'bot']);

  await page.getByRole('button', { name: 'Cenital' }).click();
  await page.getByRole('heading', { name: 'Parchís Chaos', exact: true }).click();
  await page.keyboard.press('Space');
  const inFlight = await advance(page, 220);
  expect(inFlight.game).toMatchObject({ phase: 'SELECT_MOVE', dice: 5 });
  expect(inFlight.physicsSteps).toBeGreaterThan(0);
  expect(inFlight.dicePosition.y).toBeGreaterThan(1);
  expect(inFlight.diceInMotion).toBe(true);
  await advanceToNext(page);
  await expect(page.locator('.die-face')).toHaveText('5');

  const home = await pawnAt(page, 'red:0');
  const pawn = await project(page, { ...home, y: home.y + 0.72 });
  await page.mouse.click(pawn.x, pawn.y);
  await expect(page.getByRole('button', { name: 'Ficha 1, Casa' })).toHaveAttribute('aria-pressed', 'true');

  const destination = await project(page, { x: -8.5, y: 0.29, z: -8.5 });
  await page.mouse.click(destination.x, destination.y);
  expect((await sceneSnapshot(page)).game.players[0]!.pieces[0]!.progress).toBe(0);
  expect(await pawnAt(page, 'red:0')).toEqual(home);
  await advance(page, 250);
  expect(await pawnAt(page, 'red:0')).toMatchObject({ x: -8.5, z: -8.5 });
  await expect(page.locator('.turn-color')).toHaveText('Amarillo');

  await advance(page, 5000);
  await expect(page.locator('.turn-color')).toHaveText('Rojo');
  await page.getByRole('button', { name: /tirar dado/i }).click();
  await advanceToNext(page);
  await page.getByRole('button', { name: 'Ficha 1, Casilla 0' }).click();
  await page.getByRole('button', { name: 'Mover ficha' }).click();
  expect((await sceneSnapshot(page)).game.players[0]!.pieces[0]!.progress).toBe(5);

  await advance(page, 165);
  expect((await pawnAt(page, 'red:0')).x).toBeCloseTo(-7.5);
  await advance(page, 661);
  expect(await pawnAt(page, 'red:0')).toMatchObject({ x: -3.5, z: -8.5 });
  expect((await sceneSnapshot(page)).moving).toBeNull();
});

test('pasa al color siguiente con una tirada vacía y resuelve el plazo de 30 segundos', async ({ page }) => {
  await start(page, 1);
  await advanceToNext(page);
  await expect(page.locator('.turn-timer')).toHaveText('30 s');
  await advance(page, 29_000);
  await expect(page.locator('.turn-timer')).toHaveText('1 s');
  await advanceToNext(page);
  await expect(page.getByText('El dado está rodando.')).toBeVisible();
  await advanceToNext(page);
  await expect(page.getByRole('status').filter({ hasText: 'Rojo saca 2 y pasa turno.' })).toBeVisible();
  await expect(page.locator('.turn-color')).toHaveText('Amarillo');
  expect((await sceneSnapshot(page)).game).toMatchObject({ currentSeat: 1, phase: 'PRE_ROLL', revision: 1 });
});

test('completa una partida local real, muestra estadísticas y permite volver al menú', async ({ page }) => {
  test.setTimeout(60_000);
  await start(page, 3);
  await advance(page, 3000);
  await page.getByRole('button', { name: /tirar dado/i }).click();
  await advanceToNext(page);
  await page.getByRole('button', { name: 'Ficha 1, Casa' }).click();
  await page.getByRole('button', { name: 'Mover ficha' }).click();
  const ended = await advance(page, 240_000_000);
  expect(ended.mode).toBe('results');
  expect(ended.game.winner).not.toBeNull();
  expect(ended.game.stats.captures).toBeGreaterThan(0);
  expect(ended.game.stats.itemsUsed).toBeGreaterThan(0);
  expect(ended.game.players.find(({ color }) => color === ended.game.winner)!.pieces.every(({ progress }) => progress === 'FINISH'))
    .toBe(true);
  await expect(page.getByRole('heading', { name: /^Gana / })).toBeVisible();
  await expect(page.locator('.result-captures')).toHaveText(String(ended.game.stats.captures));
  await page.getByRole('button', { name: 'Volver al menú' }).click();
  await expect(page.getByRole('button', { name: 'Jugar contra IA' })).toBeEnabled();
  await page.getByRole('button', { name: 'Jugar contra IA' }).click();
  await advance(page, 3000);
  expect((await sceneSnapshot(page)).game).toMatchObject({ phase: 'PRE_ROLL', winner: null, revision: 0 });
});

async function prepare(page: Page, seed: number, inputs: readonly ('ROLL' | PieceId)[]) {
  await start(page, seed);
  await advance(page, 3000);
  await page.evaluate((sequence) => {
    const chaos = window.chaos!;
    function waitForRed() {
      for (let steps = 0; steps < 80; steps += 1) {
        const snap = chaos.snapshot();
        if (snap.game.currentSeat === 0 && !snap.diceInMotion && !snap.moving) return;
        if (snap.nextEventAt === null) break;
        chaos.adelantar(Math.max(0, snap.nextEventAt - snap.elapsedMs) + 1);
      }
      throw new Error('No volvió el turno rojo.');
    }
    for (const input of sequence) {
      waitForRed();
      const accepted = chaos.dispatch(input === 'ROLL' ? { type: 'ROLL', actor: 0 }
        : { type: 'MOVE', actor: 0, pieceId: input });
      if (!accepted) throw new Error(`Acción esperada rechazada: ${input}`);
    }
    waitForRed();
  }, inputs);
}

test('usa la bomba portátil y el escudo desde el inventario del jugador', async ({ page }) => {
  test.setTimeout(60_000);

  await prepare(page, 295, ['ROLL', 'red:0', 'ROLL', 'red:0', 'ROLL', 'red:0', 'ROLL', 'red:0']);
  await expect(page.locator('.inventory-value')).toHaveText('Bomba portátil');
  await page.getByRole('button', { name: 'Usar', exact: true }).click();
  await page.getByRole('combobox', { name: 'Casilla para la mina' }).selectOption('11');
  await page.getByRole('button', { name: 'Colocar mina' }).click();
  expect((await sceneSnapshot(page)).game.mines).toContainEqual({ owner: 'red', tileIndex: 11 });
  await expect(page.locator('.inventory-value')).toHaveText('Vacío');

  await prepare(page, 739, ['ROLL', 'red:0', 'ROLL', 'red:0', 'ROLL', 'red:0', 'ROLL', 'red:0']);
  await expect(page.locator('.inventory-value')).toHaveText('Escudo');
  await page.getByRole('button', { name: 'Usar', exact: true }).click();
  await page.getByRole('button', { name: 'Ficha 1, Casilla 14' }).click();
  await page.getByRole('button', { name: 'Proteger ficha' }).click();
  expect((await sceneSnapshot(page)).game.players[0]!.pieces[0]!.shieldExpiry).not.toBeNull();
  await expect(page.getByRole('button', { name: 'Ficha 1, Casilla 14, Escudo' })).toBeVisible();
});

test('elige el segundo dado trucado con un plazo nuevo y conserva el RNG', async ({ page }) => {
  test.setTimeout(60_000);
  await prepare(page, 357, ['ROLL', 'red:0', 'ROLL', 'red:1', 'ROLL', 'red:0', 'ROLL', 'red:0', 'ROLL', 'red:0', 'ROLL', 'red:0']);
  await advance(page, 12_000);
  await page.getByRole('button', { name: 'Usar', exact: true }).click();
  await page.getByRole('button', { name: 'Tirar dos dados' }).click();
  await advance(page, 0);
  const choice = await sceneSnapshot(page);
  expect(choice.game).toMatchObject({ phase: 'ROLL_CHOICE', dieOptions: [5, 3] });
  await expect(page.locator('.turn-timer')).toHaveText('30 s');
  if (process.env.CHAOS_DICE_CAPTURE) await page.screenshot({ path: process.env.CHAOS_DICE_CAPTURE, fullPage: true });
  await page.getByRole('button', { name: 'Dado 2 · 3' }).click();
  await advanceToNext(page);
  await expect(page.locator('.die-face')).toHaveText('3');
  expect((await sceneSnapshot(page)).game).toMatchObject({ phase: 'SELECT_MOVE', dice: 3, rngState: choice.game.rngState });
});

test('aplica el objetivo del portal portátil sin reiniciar el reloj de tirada', async ({ page }) => {
  test.setTimeout(60_000);
  await prepare(page, 233, ['ROLL', 'red:0', 'ROLL', 'red:1', 'ROLL', 'red:0', 'ROLL', 'red:0', 'ROLL', 'red:0']);
  const before = await advance(page, 10_000);
  await page.getByRole('button', { name: 'Usar', exact: true }).click();
  const confirm = page.getByRole('button', { name: 'Cruzar portal' });
  await expect(confirm).toBeDisabled();
  await page.getByRole('combobox', { name: 'Objetivo de Portal portátil' }).selectOption('red:0/-4');
  await confirm.click();
  const after = await advanceToNext(page);
  expect(after.game.players[0]!.pieces[0]!.progress).toBe(8);
  expect(after.game.players[0]!.inventory).toBeNull();
  expect(after.nextEventAt).toBe(before.nextEventAt);
});

test.describe('controles táctiles', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

  test('selecciona la ficha 3D con un toque y confirma con el HUD', async ({ page }) => {
    await start(page, 3);
    await advance(page, 3000);
    await page.getByRole('button', { name: 'Cenital' }).tap();
    await page.getByRole('button', { name: /tirar dado/i }).tap();
    await advanceToNext(page);
    const canvas = page.getByRole('img', { name: canvasName });
    await canvas.scrollIntoViewIfNeeded();
    const world = await pawnAt(page, 'red:0');
    const pawn = await project(page, { ...world, y: world.y + 0.72 });
    await page.touchscreen.tap(pawn.x, pawn.y);
    await expect(page.getByRole('button', { name: 'Ficha 1, Casa' })).toHaveAttribute('aria-pressed', 'true');
    await page.getByRole('button', { name: 'Mover ficha' }).tap();
    await advanceToNext(page);
    await expect(page.locator('.turn-color')).toHaveText('Amarillo');
    expect((await sceneSnapshot(page)).game.players[0]!.pieces[0]!.progress).toBe(0);
  });
});

test('confirma intercambio, imán, sabotaje y doble turno desde el panel', async ({ page }) => {
  test.setTimeout(120_000);
  async function useItem(name: string, confirmation: string, target?: string) {
    await expect(page.locator('.inventory-value')).toHaveText(name);
    await page.getByRole('button', { name: 'Usar', exact: true }).click();
    const confirm = page.getByRole('button', { name: confirmation, exact: true });
    if (target) {
      await expect(confirm).toBeDisabled();
      await page.getByRole('combobox', { name: 'Objetivo de ' + name }).selectOption(target);
    }
    await confirm.click();
    const after = await sceneSnapshot(page);
    expect(after.game.players[0]!.inventory).toBeNull();
    return after.game;
  }

  await prepare(page, 302, ['ROLL', 'ROLL', 'red:0', 'ROLL', 'red:0', 'ROLL', 'red:0', 'ROLL', 'red:1', 'ROLL', 'red:0']);
  const before = (await sceneSnapshot(page)).game;
  const swapped = await useItem('Intercambio', 'Intercambiar', 'red:0/yellow:0');
  expect(swapped.players[0]!.pieces[0]!.progress).toBe((17 + Number(before.players[1]!.pieces[0]!.progress)) % 68);
  expect(swapped.players[1]!.pieces[0]!.progress).toBe(61);

  await prepare(page, 12, ['ROLL', 'ROLL', 'red:0', 'ROLL', 'red:0', 'ROLL', 'red:0', 'ROLL', 'red:0', 'ROLL', 'red:0']);
  const rival = (await sceneSnapshot(page)).game.players[1]!.pieces[1]!;
  const attracted = await useItem('Imán', 'Atraer ficha', 'yellow:1');
  expect(attracted.players[1]!.pieces[1]!.progress).toBe(Number(rival.progress) - 2);

  await prepare(page, 857, ['ROLL', 'ROLL', 'red:0', 'ROLL', 'red:0', 'ROLL', 'red:0', 'ROLL', 'red:0']);
  expect((await sceneSnapshot(page)).game.players[2]!.inventory).not.toBeNull();
  const sabotaged = await useItem('Sabotaje', 'Sabotear', '2');
  expect(sabotaged.players[2]!.inventory).toBeNull();

  await prepare(page, 774, ['ROLL', 'red:0', 'ROLL', 'red:0', 'ROLL', 'red:0', 'ROLL', 'red:0']);
  const doubled = await useItem('Doble turno', 'Reservar extra');
  expect(doubled.extraPending).toBe(true);
});
