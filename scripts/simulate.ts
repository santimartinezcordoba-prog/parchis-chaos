import { mkdir, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { BOARD_COLORS, FINISH_PROGRESS, type BoardPosition } from '../src/core/board';
import { BOX_ITEMS } from '../src/core/types';
import { standings } from '../src/core/standings';
import { chooseBotAction } from '../src/core/bots';
import { pointOf } from '../src/core/movement';
import { applyAction, createGame } from '../src/core/rules';
import type { GameState } from '../src/core/types';

const ROUND_LIMIT = 1000;
const args = new Map(process.argv.slice(2).map((arg) => {
  const match = /^--(games|seed|out)=(.+)$/.exec(arg);
  if (!match) throw new Error(`Opción desconocida: ${arg}`);
  return [match[1], match[2]] as const;
}));
const games = Number(args.get('games') ?? 1000);
const seed = Number(args.get('seed') ?? 42);
const output = args.get('out') ?? 'test-results/simulation/matches';
if (!Number.isSafeInteger(games) || games <= 0) throw new Error('El número de partidas debe ser un entero positivo.');
if (!Number.isInteger(seed) || seed < 0 || seed > 0xffff_ffff) throw new Error('Semilla fuera del rango uint32.');

function checkTransition(state: GameState, previous: GameState): void {
  if (state.revision !== previous.revision + 1
    || state.phase === 'SELECT_MOVE' && (state.dice === null || state.legalChoices.length === 0)
    || state.phase !== 'SELECT_MOVE' && (state.dice !== null || state.legalChoices.length !== 0)
    || (state.phase === 'ROLL_CHOICE') !== (state.dieOptions !== null)
    || (state.phase === 'FINISHED') !== (state.winner !== null)
    || !state.players[state.currentSeat] || (state.players[state.currentSeat]!.skipNext && !state.extraUsed && !state.winner)
    || state.extraPending && state.extraUsed) {
    throw new Error('Revisión o fase incoherente.');
  }
  if (state.round !== previous.round) {
    const total = Object.values(state.stats.events).reduce((sum, count) => sum + count, 0);
    if (total !== state.stats.effects.chaos + Math.floor((state.round - 1) / 5)) {
      throw new Error('Cantidad incorrecta de eventos de casilla y ronda.');
    }
  }
  const occupied = new Set<BoardPosition>();
  const owned = state.mines.filter(({ owner }) => owner !== null);
  const mineOwners = new Set(owned.map(({ owner }) => owner));
  if (mineOwners.size !== owned.length || state.mines.length - owned.length > 3
    || new Set(state.mines.map(({ tileIndex }) => tileIndex)).size !== state.mines.length) {
    throw new Error('Mina duplicada.');
  }
  for (const [seat, player] of state.players.entries()) {
    const expectedTurns = state.round - Number(seat > state.currentSeat);
    if (state.turnCounters[seat] !== expectedTurns) throw new Error('Contador de turnos incorrecto.');
    if (player.inventory !== null && !BOX_ITEMS.includes(player.inventory)) throw new Error('Inventario inválido.');
    if (player.pieces.length !== 4) throw new Error('Número incorrecto de fichas.');
    if (player.pieces.every(({ progress }) => progress === 'FINISH') !== (state.winner === player.color)) {
      throw new Error('Ganador incoherente.');
    }
    for (const piece of player.pieces) {
      if (piece.owner !== player.color
        || previous.players[seat]!.pieces[piece.slot]!.progress === 'FINISH' && piece.progress !== 'FINISH'
        || typeof piece.progress === 'number' && (!Number.isInteger(piece.progress) || piece.progress < 0 || piece.progress >= FINISH_PROGRESS)) {
        throw new Error(`Posición inválida de ${piece.id}.`);
      }
      const node = pointOf(piece);
      if (node?.zone === 'common' && node.kind === 'safe') continue;
      if (node && occupied.has(node)) throw new Error(`Destino compartido incorrecto de ${piece.id}.`);
      if (node) occupied.add(node);
    }
  }
}

function play(matchSeed: number) {
  let state = createGame(matchSeed, 'bots');
  while (state.winner === null && state.round <= ROUND_LIMIT) {
    const action = chooseBotAction(state);
    if (!action) throw new Error(`Semilla ${matchSeed} sin acción en la revisión ${state.revision}.`);
    const result = applyAction(state, action);
    if (!result.ok) throw new Error(`Acción del bot rechazada: ${result.reason}`);
    try {
      checkTransition(result.state, state);
    } catch (error) {
      throw new Error(`Semilla ${matchSeed}, revisión ${state.revision + 1}`, { cause: error });
    }
    state = result.state;
  }

  return {
    seed: matchSeed,
    winner: state.winner,
    timeout: state.winner === null,
    rounds: Math.min(state.round, ROUND_LIMIT),
    turns: state.stats.turns,
    turnsWithoutMove: state.stats.turnsWithoutMove,
    rolls: state.stats.rolls,
    extraRolls: state.stats.extraRolls,
    captures: state.stats.captures,
    itemsUsed: state.stats.itemsUsed,
    skippedTurns: state.stats.skippedTurns,
    ...state.stats.effects,
    ...state.stats.events,
    simulatedMs: 0,
    scoreGap: standings(state).gap,
  };
}

const start = performance.now();
const matches = Array.from({ length: games }, (_, index) => play((seed + index) >>> 0));
const completed = matches.filter(({ timeout }) => !timeout);
const wins = Object.fromEntries(BOARD_COLORS.map((color) => [
  color, completed.filter(({ winner }) => winner === color).length,
]));
const rounds = matches.map((match) => match.rounds).sort((a, b) => a - b);
const summary = {
  seed, games, completed: completed.length, timeouts: games - completed.length, invariantViolations: 0,
  roundLimit: ROUND_LIMIT,
  wins,
  minRounds: rounds[0],
  medianRounds: (rounds[Math.floor((rounds.length - 1) / 2)]! + rounds[Math.floor(rounds.length / 2)]!) / 2,
  maxRounds: rounds.at(-1),
};
await mkdir(dirname(output), { recursive: true });
const header = Object.keys(matches[0]!).join(',');
await writeFile(`${output}.csv`, `${header}\n${matches.map((match) => Object.values(match).join(',')).join('\n')}\n`);
await writeFile(`${output}.json`, `${JSON.stringify(summary, null, 2)}\n`);
console.log(JSON.stringify({ ...summary, runtimeMs: Math.round(performance.now() - start), output }, null, 2));
