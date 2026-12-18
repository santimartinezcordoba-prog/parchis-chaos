import { FINISH_PROGRESS } from './board';
import type { GameState, Progress } from './types';

export function progressScore(progress: Progress): number {
  return progress === 'HOME' ? 0 : progress === 'FINISH' ? FINISH_PROGRESS + 1 : progress + 1;
}

export function standings(state: GameState) {
  const scores = state.players.map(({ seat, pieces }) => ({
    seat,
    score: pieces.reduce((sum, { progress }) => sum + progressScore(progress), 0),
    finished: pieces.filter(({ progress }) => progress === 'FINISH').length,
  }));
  const leader = scores.reduce((a, b) => b.score > a.score || (b.score === a.score && b.finished > a.finished) ? b : a);
  // Players are in color order. Last place breaks a points tie in reverse color order.
  const last = scores.reduce((a, b) => b.score <= a.score ? b : a);
  const tie = scores.every(({ score, finished }) => score === leader.score && finished === leader.finished);
  return { leader, last, tie, gap: leader.score - last.score };
}
