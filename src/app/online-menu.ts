import { createClientController, type RoomView } from '../net/client-controller';
import { lobbyPlayerCount, type RoomIntent } from '../net/protocol';
import { createRoomService, roomError, type RoomService } from '../net/room-service';
import { required } from './dom';

type RemoteAccess = {
  send(intent: RoomIntent): boolean;
  close(): void;
};

export function attachOnlineMenu(
  viewer: HTMLElement, seed: () => number,
  game: { enterOnline(access: RemoteAccess): boolean; receiveRoom(view: RoomView): void; leaveOnline(): void },
) {
  const options = required<HTMLElement>('.online-options', viewer);
  const setup = required<HTMLElement>('.online-setup', viewer);
  const create = required<HTMLFormElement>('.room-create', viewer);
  const join = required<HTMLFormElement>('.room-join', viewer);
  const seats = required<HTMLSelectElement>('#room-capacity', viewer);
  const code = required<HTMLInputElement>('#room-join-code', viewer);
  const closeWaiting = required<HTMLButtonElement>('.close-room-waiting', viewer);
  const closeActive = required<HTMLButtonElement>('.close-room-active', viewer);
  const notice = required<HTMLElement>('.room-waiting-status', viewer);
  const roster = required<HTMLUListElement>('.room-waiting-members', viewer);
  const lobbyActions = required<HTMLElement>('.room-waiting-actions', viewer);
  const readyButton = required<HTMLButtonElement>('.room-ready', viewer);
  const startButton = required<HTMLButtonElement>('.room-start', viewer);
  const botControls = required<HTMLElement>('.room-bots', viewer);
  const addBot = required<HTMLButtonElement>('.add-bot', viewer);
  const removeBot = required<HTMLButtonElement>('.remove-bot', viewer);
  const roleLabel = required<HTMLElement>('.online-role', viewer);
  const resultStatus = required<HTMLElement>('.result-network', viewer);
  const ranking = required<HTMLDialogElement>('.ranking', viewer);
  const rankingStatus = required<HTMLElement>('.ranking-status', ranking);
  const table = required<HTMLTableElement>('table', ranking);
  const roomCode = required<HTMLElement>('.room-waiting-code', viewer);
  const footer = required<HTMLElement>('.online-footer', viewer);
  const status = required<HTMLElement>('.online-status', footer);
  const url = import.meta.env.VITE_SUPABASE_URL?.trim();
  const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY?.trim();
  let service: RoomService | undefined;
  if (url && key) {
    try {
      service = createRoomService(url, key);
    } catch {
      setup.textContent = 'Revisa la URL y la clave pública de Supabase.';
    }
  }
  options.hidden = !service;
  setup.hidden = !!service;
  let controller: ReturnType<typeof createClientController> | undefined;
  const sessionKey = 'parchis-chaos:room:' + url;
  let botCount = 0;
  let generation = 0;
  let opening = false;
  const listeners = new AbortController();
  const config = { signal: listeners.signal };

  function close() {
    sessionStorage.removeItem(sessionKey);
    resultStatus.hidden = true;
    generation += 1;
    opening = false;
    controller?.close();
    controller = undefined;
    footer.hidden = true;
  }

  function show(view: RoomView) {
    const { room, members, seat, host, connected, error, lobbyBusy } = view;
    const waiting = room?.status === 'waiting';
    const me = members.find((member) => member.seat === seat);
    roster.hidden = !waiting;
    lobbyActions.hidden = !waiting || !me;
    readyButton.disabled = !connected || lobbyBusy;
    readyButton.setAttribute('aria-pressed', String(me?.ready ?? false));
    readyButton.textContent = me?.ready ? 'Ya no estoy listo' : 'Estoy listo';
    startButton.hidden = !host;
    botCount = room?.bot_count ?? 0;
    botControls.hidden = !host;
    addBot.disabled = !connected || lobbyBusy || members.length + botCount >= (room?.capacity ?? 0);
    removeBot.disabled = !connected || lobbyBusy || botCount === 0;
    startButton.disabled = !connected || lobbyBusy || !lobbyPlayerCount(members, botCount);
    const entries = members.map(({ uid, seat: playerSeat, ready, connected: present }) => {
      const entry = document.createElement('li');
      const role = uid === room?.host_uid ? ' · Anfitrión' : '';
      const own = playerSeat === seat ? ' (tú)' : '';
      entry.textContent = `Jugador ${playerSeat + 1}${own}${role} · ${!present ? 'Desconectado' : ready ? 'Listo' : 'No listo'}`;
      return entry;
    });
    for (let index = 0; index < botCount; index++) {
      const entry = document.createElement('li');
      entry.textContent = 'Bot ' + (index + 1);
      entries.push(entry);
    }
    roster.replaceChildren(...entries);
    roomCode.textContent = room?.code ?? '';
    roomCode.hidden = !room;
    const capacity = room ? `${members.length + botCount}/${room.capacity}` : '';
    notice.textContent = error ?? (room
      ? `${capacity} plazas ocupadas. ${host ? 'Comparte el código. Podrás iniciar cuando todos estén listos.' : 'El anfitrión iniciará la partida.'}`
      : 'Conectando con Supabase…');
    footer.hidden = room?.snapshot == null;
    closeActive.hidden = room?.status === 'finished';
    status.textContent = room ? `Sala ${room.code} · ${error ?? (connected ? 'En directo' : 'Desconectada')}` : '';
    roleLabel.textContent = host ? 'Anfitrión' : 'Jugador ' + ((seat ?? 0) + 1);
    resultStatus.hidden = room?.status !== 'finished';
    resultStatus.textContent = view.resultSaved ? 'Resultado guardado' : error ?? 'Guardando resultado…';
    game.receiveRoom(view);
  }

  async function open(request: (roomService: RoomService, uid: string) => Promise<string>) {
    if (!service || opening || controller) return;
    if (!game.enterOnline({ send: (intent) => controller?.send(intent) ?? false, close })) return;
    opening = true;
    const version = ++generation;
    roomCode.hidden = true;
    roster.hidden = true;
    lobbyActions.hidden = true;
    notice.textContent = 'Conectando con Supabase…';
    closeWaiting.focus({ preventScroll: true });
    try {
      const uid = await service.identity();
      if (version !== generation) return;
      const roomId = await request(service, uid);
      if (version !== generation) return;
      sessionStorage.setItem(sessionKey, JSON.stringify({ uid, roomId }));
      controller = createClientController(service, uid, roomId, seed, show);
    } catch (error) {
      if (version === generation) notice.textContent = roomError(error);
    } finally {
      if (version === generation) opening = false;
    }
  }

  required<HTMLButtonElement>('.open-ranking', viewer).addEventListener('click', async () => {
    if (!service) return;
    table.hidden = true;
    rankingStatus.textContent = 'Cargando clasificación…';
    ranking.showModal();
    try {
      const rows = await service.ranking();
      const body = table.tBodies[0]!;
      body.replaceChildren();
      for (const { alias, games, wins, finished, mine } of rows) {
        const row = body.insertRow();
        row.toggleAttribute('data-own', mine);
        for (const value of [mine ? alias + ' (tú)' : alias, games, wins, finished]) {
          row.insertCell().textContent = String(value);
        }
      }
      rankingStatus.textContent = rows.length ? 'Por victorias y fichas en meta.' : 'Todavía no hay resultados.';
      table.hidden = !rows.length;
    } catch (reason) {
      rankingStatus.textContent = roomError(reason);
    }
  }, config);

  create.addEventListener('submit', (event) => {
    event.preventDefault();
    const capacity = Number(seats.value);
    if (capacity === 2 || capacity === 3 || capacity === 4) {
      void open((roomService) => roomService.create(capacity));
    }
  }, config);
  join.addEventListener('submit', (event) => {
    event.preventDefault();
    const roomCode = code.value.trim().toUpperCase();
    if (/^[A-Z]{4}$/.test(roomCode)) void open((roomService) => roomService.join(roomCode));
  }, config);
  code.addEventListener('input', () => { code.value = code.value.toUpperCase(); }, config);
  addBot.addEventListener('click', () => controller?.setBots(botCount + 1), config);
  removeBot.addEventListener('click', () => controller?.setBots(botCount - 1), config);
  readyButton.addEventListener('click', () => controller?.toggleReady(), config);
  startButton.addEventListener('click', () => controller?.start(), config);
  closeWaiting.addEventListener('click', () => {
    closeWaiting.disabled = true;
    void (async () => {
      try {
        await controller?.leaveLobby();
        game.leaveOnline();
      } catch (error) {
        notice.textContent = roomError(error);
      } finally {
        closeWaiting.disabled = false;
      }
    })();
  }, config);
  closeActive.addEventListener('click', async () => {
    closeActive.disabled = true;
    try {
      await controller?.depart();
    } catch {
      // If offline, the remaining peers elect a host when the 12-second lease ends.
    } finally {
      closeActive.disabled = false;
      game.leaveOnline();
    }
  }, config);

  const saved = service && sessionStorage.getItem(sessionKey);
  if (saved) {
    void open(async (api, uid) => {
      const previous = JSON.parse(saved);
      if (previous.uid !== uid) throw new Error('MEMBER_REQUIRED');
      const { room } = await api.read(previous.roomId);
      return room.id;
    });
  }

  return () => {
    generation += 1;
    controller?.close();
    listeners.abort();
  };
}
