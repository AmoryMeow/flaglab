import { describe, expect, it } from 'vitest';
import { Backoff } from '#src/backoff.js';
import { seededRandom } from '#src/fake-environment.test-data.js';

const SEED = 20_261_229;

describe('Backoff', () => {
  it('draws each delay below a ceiling that doubles from 1 s to 30 s', () => {
    const random = seededRandom(SEED);
    const expected = seededRandom(SEED);
    const backoff = new Backoff(random);

    const delays = Array.from({ length: 8 }, () => backoff.next());

    const ceilings = [1_000, 2_000, 4_000, 8_000, 16_000, 30_000, 30_000, 30_000];
    expect(delays).toStrictEqual(ceilings.map((ceiling) => Math.floor(expected() * ceiling)));
  });

  it('stays below the ceiling for the largest random number', () => {
    const backoff = new Backoff(() => 1 - Number.EPSILON);

    expect(backoff.next()).toBe(999);
    expect(backoff.next()).toBe(1_999);
  });

  it('starts again from 1 s after a reset', () => {
    const backoff = new Backoff(() => 0.5);
    backoff.next();
    backoff.next();

    backoff.reset();

    expect(backoff.next()).toBe(500);
  });
});
