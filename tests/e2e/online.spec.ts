import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { expect, test, type APIRequestContext, type Page } from '@playwright/test';

const url = process.env.VITE_SUPABASE_URL;
const key = process.env.VITE_SUPABASE_PUBLISHABLE_KEY;
test.skip(!url || !key, 'La integración requiere una instancia de Supabase de prueba.');

async function snapshot(page: Page) {
  return page.evaluate(() => window.chaos!.snapshot());
}

async function identity(page: Page) {
  return page.evaluate(() => {
    const key = Object.keys(localStorage).find((entry) => entry.endsWith('-auth-token'))!;
    const session = JSON.parse(localStorage.getItem(key)!) as { access_token: string; user: { id: string } };
    return { token: session.access_token, uid: session.user.id };
  });
}

function headers(token: string) {
  return { apikey: key!, authorization: `Bearer ${token}` };
}

function rpc(request: APIRequestContext, token: string, method: string, data: object) {
  return request.post(`${url}/rest/v1/rpc/${method}`, { headers: headers(token), data });
}

test('sincroniza dos identidades anónimas y cuatro revisiones por Supabase Realtime', async ({ browser, request }) => {
  test.setTimeout(150_000);
  const hostContext = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const guestContext = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  try {
    const [host, guest] = await Promise.all([hostContext.newPage(), guestContext.newPage()]);
    await Promise.all([host.goto('/?seed=22'), guest.goto('/')]);
    await expect(host.getByText('WebGL activo')).toBeVisible({ timeout: 20_000 });
    await expect(guest.getByText('WebGL activo')).toBeVisible({ timeout: 20_000 });

    const hostRealtime: string[] = [];
    const guestRealtime: string[] = [];
    host.on('websocket', (socket) => hostRealtime.push(socket.url()));
    guest.on('websocket', (socket) => guestRealtime.push(socket.url()));
    await host.locator('#room-capacity').selectOption('4');
    await host.getByRole('button', { name: 'Crear sala' }).click();
    await expect(host.locator('.room-waiting-status')).toContainText('1/4 plazas ocupadas', { timeout: 25_000 });
    const code = await host.locator('.room-waiting-code').innerText();
    expect(code).toMatch(/^[A-Z]{4}$/);

    await guest.getByLabel('Código de sala').fill(code.toLowerCase());
    await guest.getByRole('button', { name: 'Unirse' }).click();
    const start = host.getByRole('button', { name: 'Iniciar partida' });
    await expect(host.locator('.room-waiting-status')).toContainText('2/4 plazas ocupadas', { timeout: 25_000 });
    await expect(start).toBeDisabled();
    await expect(guest.getByRole('button', { name: 'Iniciar partida' })).toBeHidden();
    await host.getByRole('button', { name: 'Estoy listo' }).click();
    await expect(host.getByRole('button', { name: 'Ya no estoy listo' })).toHaveAttribute('aria-pressed', 'true');
    await expect(start).toBeDisabled();
    await guest.getByRole('button', { name: 'Estoy listo' }).click();
    await expect(start).toBeEnabled({ timeout: 20_000 });
    await guest.getByRole('button', { name: 'Ya no estoy listo' }).click();
    await expect(start).toBeDisabled({ timeout: 20_000 });
    await guest.getByRole('button', { name: 'Estoy listo' }).click();
    await expect(start).toBeEnabled({ timeout: 20_000 });
    await expect(host.locator('.online-footer')).toBeHidden();
    await start.click();
    await expect(host.locator('.online-footer')).toBeVisible({ timeout: 30_000 });
    await expect(guest.locator('.online-footer')).toBeVisible({ timeout: 30_000 });
    await expect(host.locator('.online-status')).toHaveText(`Sala ${code} · En directo`, { timeout: 30_000 });
    await expect(guest.locator('.online-status')).toHaveText(`Sala ${code} · En directo`, { timeout: 30_000 });
    expect(hostRealtime.some((socket) => socket.includes('/realtime/v1/websocket'))).toBe(true);
    expect(guestRealtime.some((socket) => socket.includes('/realtime/v1/websocket'))).toBe(true);

    const hostUser = await identity(host);
    const guestUser = await identity(guest);
    expect(hostUser.uid).not.toBe(guestUser.uid);
    const initial = await snapshot(host);
    expect(initial.room).toMatchObject({ code, connected: true, host: true, seat: 0 });
    expect((await snapshot(guest)).room).toMatchObject({ code, connected: true, host: false, seat: 1 });
    expect(initial.game.players.map(({ color }) => color)).toEqual(['red', 'green']);
    expect(initial.pieces).toHaveLength(8);
    expect(initial.game).toEqual((await snapshot(guest)).game);

    const roomQuery = await request.get(`${url}/rest/v1/rooms?code=eq.${code}&select=id,epoch`, { headers: headers(hostUser.token) });
    expect(roomQuery.ok()).toBe(true);
    const { id, epoch } = (await roomQuery.json() as { id: string; epoch: number }[])[0]!;
    const submit = (token: string, base: number, payload: object, actionId: string = crypto.randomUUID()) => rpc(
      request, token, 'chaos_submit_action',
      { p_room_id: id, p_epoch: epoch, p_action_id: actionId, p_base_revision: base, p_payload: payload },
    );
    for (const payload of [
      { type: 'CHOOSE_DIE', index: 0 },
      { type: 'USE_ITEM', item: 'TRICK_DIE', value: 6 },
      { type: 'USE_ITEM', item: 'PORTAL', pieceId: 'red:0', delta: 8 },
      { type: 'USE_ITEM', item: 'SWAP', pieceId: 'red:0', targetId: 'green:4' },
    ]) {
      const bad = await submit(hostUser.token, 0, payload);
      expect(await bad.json()).toMatchObject({ message: 'BAD_ACTION' });
    }
    const illegalTurn = await submit(guestUser.token, 0, { type: 'ROLL' });
    expect(illegalTurn.ok()).toBe(false);
    expect(await illegalTurn.json()).toMatchObject({ message: 'WRONG_TURN' });

    const outsider = await request.post(`${url}/auth/v1/signup`, { headers: { apikey: key! }, data: { data: {} } });
    expect(outsider.ok()).toBe(true);
    const outsiderToken: string = (await outsider.json()).access_token;
    const privateRoom = await request.get(`${url}/rest/v1/rooms?id=eq.${id}&select=id`, { headers: headers(outsiderToken) });
    expect(privateRoom.ok()).toBe(true);
    expect(await privateRoom.json()).toEqual([]);
    const forbiddenWrite = await request.patch(`${url}/rest/v1/rooms?id=eq.${id}`, {
      headers: headers(guestUser.token), data: { revision: 15 },
    });
    expect(forbiddenWrite.ok()).toBe(false);

    const hostRoll = host.getByRole('button', { name: /tirar dado/i });
    await expect(guest.getByRole('button', { name: /tirar dado/i })).toBeDisabled();
    await hostRoll.dblclick({ force: true });
    await expect(host.locator('.die-face')).toHaveText('5', { timeout: 25_000 });
    await expect(guest.locator('.die-face')).toHaveText('5', { timeout: 25_000 });
    const rolled = await snapshot(host);
    expect(rolled.game).toMatchObject({ revision: 1, dice: 5, phase: 'SELECT_MOVE' });
    expect(rolled.game).toEqual((await snapshot(guest)).game);

    const rolls = await request.get(
      `${url}/rest/v1/actions?room_id=eq.${id}&base_revision=eq.0&select=action_id,status`, { headers: headers(hostUser.token) },
    );
    const entries = await rolls.json() as { action_id: string; status: string }[];
    expect(entries).toHaveLength(1);
    expect(entries[0]!.status).toBe('accepted');
    const duplicate = await submit(hostUser.token, 0, { type: 'ROLL' }, entries[0]!.action_id);
    expect(await duplicate.json()).toMatchObject({ message: 'ACTION_DUPLICATE' });

    const invalidId = crypto.randomUUID();
    const invalidMove = await submit(hostUser.token, 1, { type: 'MOVE', pieceId: 'green:0' }, invalidId);
    expect(invalidMove.ok()).toBe(true);
    await expect.poll(async () => {
      const row = await request.get(`${url}/rest/v1/actions?action_id=eq.${invalidId}&select=status`, {
        headers: headers(hostUser.token),
      });
      return (await row.json())[0]?.status;
    }, { timeout: 20_000 }).toBe('rejected');
    expect((await snapshot(host)).game).toEqual(rolled.game);

    await host.getByRole('button', { name: 'Ficha 1, Casa' }).click();
    await host.getByRole('button', { name: 'Mover ficha' }).click();
    await expect(guest.getByRole('button', { name: /tirar dado/i })).toBeEnabled({ timeout: 25_000 });
    expect((await snapshot(guest)).game.players[0]!.pieces[0]!.progress).toBe(0);
    expect((await snapshot(guest)).game).toEqual((await snapshot(host)).game);

    const stale = await submit(hostUser.token, 1, { type: 'MOVE', pieceId: 'red:1' });
    expect(await stale.json()).toMatchObject({ message: 'STALE_ACTION' });

    await guest.getByRole('button', { name: /tirar dado/i }).click();
    await expect(guest.getByRole('button', { name: 'Ficha 1, Casa' })).toBeEnabled({ timeout: 25_000 });
    await expect(host.locator('.die-face')).toHaveText('5', { timeout: 25_000 });
    expect((await snapshot(host)).game.revision).toBe(3);
    await guest.getByRole('button', { name: 'Ficha 1, Casa' }).click();
    await guest.getByRole('button', { name: 'Mover ficha' }).click();
    await expect(hostRoll).toBeEnabled({ timeout: 25_000 });
    await expect.poll(async () => (await snapshot(guest)).game.revision, { timeout: 25_000 }).toBe(4);
    await expect.poll(async () => (await snapshot(guest)).moving, { timeout: 25_000 }).toBeNull();

    const synced = await snapshot(host);
    expect(synced.game).toEqual((await snapshot(guest)).game);
    expect(synced.pieces).toEqual((await snapshot(guest)).pieces);
    expect(synced.game.players[1]!.pieces[0]!.progress).toBe(0);
    expect(synced.game.revision).toBe(4);

    await guest.reload();
    await expect(guest.locator('.online-footer')).toBeVisible({ timeout: 25_000 });
    expect((await identity(guest)).uid).toBe(guestUser.uid);
    await expect(guest.locator('.online-status')).toHaveText(`Sala ${code} · En directo`, { timeout: 25_000 });
    expect((await snapshot(guest)).room?.seat).toBe(1);
    expect((await snapshot(guest)).game).toEqual(synced.game);
    await expect(guest.locator('.die-face')).toHaveText('5');
    await expect(guest.locator('.die-source')).toHaveText('Verde');
    expect((await snapshot(guest)).pieces).toEqual(synced.pieces);

    const captures = process.env.CHAOS_NET_CAPTURE_DIR;
    if (captures) {
      await mkdir(captures, { recursive: true });
      await Promise.all([
        host.screenshot({ path: join(captures, 'sesion-06-anfitrion.png'), fullPage: true }),
        guest.screenshot({ path: join(captures, 'sesion-06-invitado.png'), fullPage: true }),
      ]);
    }
  } finally {
    await Promise.all([hostContext.close(), guestContext.close()]);
  }
});

test('migra al perder el anfitrión, respeta el plazo y reanuda con un bot', async ({ browser, request }) => {
  test.setTimeout(180_000);
  const a = await browser.newContext({ viewport: { width: 1100, height: 800 } });
  const b = await browser.newContext({ viewport: { width: 1100, height: 800 } });
  try {
    const [host, guest] = await Promise.all([a.newPage(), b.newPage()]);
    await Promise.all([host.goto('/?seed=5'), guest.goto('/')]);
    await host.locator('#room-capacity').selectOption('3');
    await host.getByRole('button', { name: 'Crear sala' }).click();
    await expect(host.locator('.room-waiting-status')).toContainText('1/3', { timeout: 25_000 });
    const code = await host.locator('.room-waiting-code').innerText();
    await guest.getByLabel('Código de sala').fill(code);
    await guest.getByRole('button', { name: 'Unirse' }).click();
    await expect(host.locator('.room-waiting-status')).toContainText('2/3', { timeout: 25_000 });
    await expect(guest.getByRole('button', { name: 'Añadir bot' })).toBeHidden();
    await host.getByRole('button', { name: 'Añadir bot' }).click();
    await expect(guest.locator('.room-waiting-members')).toContainText('Bot 1', { timeout: 20_000 });
    await host.getByRole('button', { name: 'Quitar bot' }).click();
    await expect(guest.locator('.room-waiting-status')).toContainText('2/3', { timeout: 20_000 });
    await host.getByRole('button', { name: 'Añadir bot' }).click();
    await expect(guest.locator('.room-waiting-status')).toContainText('3/3', { timeout: 20_000 });
    await host.getByRole('button', { name: 'Estoy listo' }).click();
    await guest.getByRole('button', { name: 'Estoy listo' }).click();
    const previous = await identity(host);
    const credentials = await identity(guest);
    const roomQuery = await request.get(`${url}/rest/v1/rooms?code=eq.${code}&select=id`, {
      headers: headers(previous.token),
    });
    const [{ id }] = await roomQuery.json();
    await host.getByRole('button', { name: 'Iniciar partida' }).click();
    await expect(guest.locator('.online-footer')).toBeVisible({ timeout: 25_000 });
    const initial = await snapshot(guest);
    expect(initial.game.players.map(({ kind }) => kind)).toEqual(['human', 'human', 'bot']);
    expect(initial.room).toMatchObject({ host: false, epoch: 0 });
    await host.close();

    await expect(guest.locator('.online-role')).toHaveText('Anfitrión', { timeout: 22_000 });
    const migrated = await snapshot(guest);
    expect(migrated.room).toMatchObject({ host: true, epoch: 1, seat: 1, deadline: initial.room!.deadline });
    expect(migrated.game).toEqual(initial.game);
    const denied = await rpc(request, previous.token, 'chaos_resolve_action', {
      p_room_id: id, p_epoch: 0, p_base_revision: 0, p_action_id: null, p_snapshot: initial.game, p_events: [],
    });
    expect(await denied.json()).toMatchObject({ message: 'HOST_REQUIRED' });
    await expect(guest.getByRole('button', { name: /tirar dado/i })).toBeEnabled({ timeout: 30_000 });
    expect((await snapshot(guest)).game).toMatchObject({ revision: 1, currentSeat: 1 });
    await guest.getByRole('button', { name: /tirar dado/i }).click();
    await expect.poll(async () => (await snapshot(guest)).game.revision, { timeout: 20_000 }).toBe(3);
    const history = await request.get(
      `${url}/rest/v1/actions?room_id=eq.${id}&select=payload,actor_uid&order=base_revision`,
      { headers: headers(credentials.token) },
    );
    const actions = await history.json();
    expect(actions.map((entry: { payload: { type: string } }) => entry.payload.type)).toEqual(['TIMEOUT', 'ROLL', 'BOT']);
    expect(actions[2].actor_uid).toBeNull();

    const returning = await a.newPage();
    await returning.goto('/');
    await returning.getByLabel('Código de sala').fill(code);
    await returning.getByRole('button', { name: 'Unirse' }).click();
    await expect(returning.locator('.online-footer')).toBeVisible({ timeout: 25_000 });
    expect((await snapshot(returning)).room).toMatchObject({ host: false, seat: 0, epoch: 1 });
    await guest.getByRole('button', { name: 'Salir de la sala' }).click();
    await expect(returning.locator('.online-role')).toHaveText('Anfitrión', { timeout: 10_000 });
    expect((await snapshot(returning)).room?.epoch).toBe(2);
    await guest.getByRole('button', { name: 'Ver clasificación' }).click();
    await expect(guest.locator('.ranking-status')).toHaveText(/Por victorias|Todavía no hay resultados/, { timeout: 10_000 });
  } finally {
    await Promise.all([a.close(), b.close()]);
  }
});
