import { describe, expect, it } from 'vitest';
import { SceneClock } from '../../src/app/scene-clock';

describe('reloj de la escena', () => {
  it('mide el tiempo desde el primer fotograma', () => {
    const clock = new SceneClock();
    clock.frame(127);
    expect(clock.elapsedMs).toBe(0);
    clock.frame(143);
    clock.frame(183);
    expect(clock.elapsedMs).toBe(56);
  });

  it('avanza de forma virtual sin depender de nuevos fotogramas', () => {
    const clock = new SceneClock();
    clock.frame(50);
    clock.frame(75);
    clock.advanceBy(0);
    clock.frame(10_000);
    clock.advanceBy(500);
    clock.advanceBy(200.5);
    expect(clock.elapsedMs).toBe(725.5);
  });

  it('rechaza avances inválidos y conserva el reloj real', () => {
    const clock = new SceneClock();
    clock.frame(10);
    for (const invalid of [-1, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(() => clock.advanceBy(invalid)).toThrow(RangeError);
      expect(clock.elapsedMs).toBe(0);
    }
    clock.frame(50);
    expect(clock.elapsedMs).toBe(40);
  });
});
