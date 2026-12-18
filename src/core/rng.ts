const UINT32_RANGE = 0x1_0000_0000;

export function nextUint32(state: number) {
  // Mulberry32. The additive state can be restored using a single unsigned integer.
  const next = (state + 0x6d2b79f5) >>> 0;
  let mixed = Math.imul(next ^ (next >>> 15), next | 1);
  mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), mixed | 61);
  return { value: (mixed ^ (mixed >>> 14)) >>> 0, state: next };
}

export function drawUniform(state: number, size: number) {
  if (!Number.isInteger(size) || size < 1 || size > UINT32_RANGE) {
    throw new RangeError('El tamaño del sorteo debe ser un entero entre 1 y 2³².');
  }
  const limit = UINT32_RANGE - (UINT32_RANGE % size);
  let draw = nextUint32(state);
  // Reject the incomplete final interval so each outcome has the same number of inputs.
  while (draw.value >= limit) draw = nextUint32(draw.state);
  return { value: draw.value % size, state: draw.state };
}

export function rollDie(state: number) {
  const draw = drawUniform(state, 6);
  return { ...draw, value: draw.value + 1 };
}
