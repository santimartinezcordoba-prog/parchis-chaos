export class SceneClock {
  private previousFrame: number | undefined;
  private virtual = false;
  private elapsed = 0;

  get elapsedMs(): number {
    return this.elapsed;
  }

  frame(timestampMs: number): void {
    if (this.virtual) return;

    if (this.previousFrame !== undefined) {
      this.elapsed += timestampMs - this.previousFrame;
    }
    this.previousFrame = timestampMs;
  }

  advanceBy(ms: number): void {
    const nextElapsed = this.elapsed + ms;
    if (!Number.isFinite(ms) || ms < 0 || !Number.isFinite(nextElapsed)) {
      throw new RangeError('El avance debe ser un número finito de milisegundos mayor o igual que cero.');
    }

    this.virtual = true;
    this.elapsed = nextElapsed;
  }
}
