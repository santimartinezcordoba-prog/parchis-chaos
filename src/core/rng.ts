const UINT32_RANGE = 0x1_0000_0000;
const DIE_SIZE = 6;
const DIE_LIMIT = UINT32_RANGE - (UINT32_RANGE % DIE_SIZE);

export function nextUint32(state: number) {
  // Mulberry32. The additive state can be restored using a single unsigned integer.
  const next = (state + 0x6d2b79f5) >>> 0;
  let mixed = Math.imul(next ^ (next >>> 15), next | 1);
  mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), mixed | 61);
  return { value: (mixed ^ (mixed >>> 14)) >>> 0, state: next };
}

export function rollDie(state: number) {
  let draw = nextUint32(state);
  // Reject the incomplete final interval so each of the six faces has the same number of inputs.
  while (draw.value >= DIE_LIMIT) draw = nextUint32(draw.state);
  return { value: (draw.value % DIE_SIZE) + 1, state: draw.state };
}
