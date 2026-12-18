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
  let generation = 0;
  let opening = false;
  const listeners = new AbortController();
  const config = { signal: listeners.signal };

  function close() {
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
    startButton.disabled = !connected || lobbyBusy || !lobbyPlayerCount(members);
    const entries = members.map(({ uid, seat: playerSeat, ready }) => {
      const entry = document.createElement('li');
      const role = uid === room?.host_uid ? ' · Anfitrión' : '';
      const own = playerSeat === seat ? ' (tú)' : '';
      entry.textContent = `Jugador ${playerSeat + 1}${own}${role} · ${ready ? 'Listo' : 'No listo'}`;
      return entry;
    });
    roster.replaceChildren(...entries);
    roomCode.textContent = room?.code ?? '';
    roomCode.hidden = !room;
    const capacity = room ? `${members.length}/${room.capacity}` : '';
    notice.textContent = error ?? (room
      ? `${capacity} plazas ocupadas. ${host ? 'Comparte el código. Podrás iniciar cuando todos estén listos.' : 'El anfitrión iniciará la partida.'}`
      : 'Conectando con Supabase…');
    footer.hidden = room?.snapshot == null;
    closeActive.hidden = room?.status === 'finished';
    status.textContent = room ? `Sala ${room.code} · ${error ?? (connected ? 'En directo' : 'Desconectada')}` : '';
    game.receiveRoom(view);
  }

  async function open(request: (roomService: RoomService) => Promise<string>) {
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
      const roomId = await request(service);
      if (version !== generation) return;
      controller = createClientController(service, uid, roomId, seed, show);
    } catch (error) {
      if (version === generation) notice.textContent = roomError(error);
    } finally {
      if (version === generation) opening = false;
    }
  }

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
  closeActive.addEventListener('click', game.leaveOnline, config);

  return () => {
    close();
    listeners.abort();
  };
}
