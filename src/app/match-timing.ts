export const COUNTDOWN_MS = 3000;
export const HUMAN_DECISION_MS = 30_000;
export const BOT_DECISION_MS = 650;

export function formatDuration(ms: number): string {
  const seconds = Math.floor(ms / 1000);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}
