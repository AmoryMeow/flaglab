const C1 = 0xcc9e2d51;
const C2 = 0x1b873593;

function rotl32(value: number, bits: number): number {
  return (value << bits) | (value >>> (32 - bits));
}

function fmix32(hash: number): number {
  let h = hash;
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return h;
}

function scramble(block: number): number {
  return Math.imul(rotl32(Math.imul(block, C1), 15), C2);
}

export function murmur3(bytes: Uint8Array, seed: number): number {
  // Every index read below is less than bytes.length, so each `!` holds.
  let hash = seed;
  const blocks = bytes.length >>> 2;

  for (let i = 0; i < blocks; i++) {
    const offset = i * 4;
    const block =
      bytes[offset]! |
      (bytes[offset + 1]! << 8) |
      (bytes[offset + 2]! << 16) |
      (bytes[offset + 3]! << 24);
    hash ^= scramble(block);
    hash = rotl32(hash, 13);
    hash = (Math.imul(hash, 5) + 0xe6546b64) | 0;
  }

  const tail = blocks * 4;
  const left = bytes.length - tail;
  if (left > 0) {
    let k = 0;
    if (left === 3) {
      k ^= bytes[tail + 2]! << 16;
    }
    if (left >= 2) {
      k ^= bytes[tail + 1]! << 8;
    }
    k ^= bytes[tail]!;
    hash ^= scramble(k);
  }

  hash ^= bytes.length;
  hash = fmix32(hash);
  return hash >>> 0;
}
