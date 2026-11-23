import { readFileSync } from 'node:fs';
import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { murmur3 } from '#src/murmur3.js';
import { encodeUtf8 } from '#src/utf8.js';
import * as rules from '#src/index.js';
import { bucket, BUCKET_COUNT, BUCKETING_ALGORITHM } from '#src/index.js';

type Vectors = {
  hashVectors: { input: string; hash: number }[];
  bucketVectors: { salt: string; subjectId: string; hash: number; bucket: number }[];
};

const vectors: unknown = JSON.parse(
  readFileSync(new URL('../fixtures/bucketing.json', import.meta.url), 'utf8'),
);
function isVectors(value: unknown): value is Vectors {
  return (
    typeof value === 'object' &&
    value !== null &&
    'hashVectors' in value &&
    'bucketVectors' in value &&
    Array.isArray(value.hashVectors) &&
    Array.isArray(value.bucketVectors)
  );
}
if (!isVectors(vectors)) {
  throw new Error('fixtures/bucketing.json has an unexpected shape');
}

const SEED = 20261123;

// fc.string() never produces lone surrogates, so strings are also built from arbitrary UTF-16 code units.
const anyString = fc.oneof(
  fc.string({ unit: 'binary' }),
  fc.array(fc.integer({ min: 0, max: 0xffff })).map((codes) => String.fromCharCode(...codes)),
);

describe('known-answer vectors', () => {
  it.each(vectors.hashVectors)('hash of $input', ({ input, hash }) => {
    expect(murmur3(encodeUtf8(input), 0)).toBe(hash);
  });

  it.each(vectors.bucketVectors)(
    'bucket of $salt : $subjectId',
    ({ salt, subjectId, hash, bucket: expected }) => {
      expect(murmur3(encodeUtf8(`${salt}:${subjectId}`), 0)).toBe(hash);
      expect(bucket(salt, subjectId)).toBe(expected);
    },
  );

  it('include a hash that a signed reading would bucket differently', () => {
    const signed = vectors.bucketVectors.filter(({ hash }) => hash >= 2 ** 31);
    expect(signed.length).toBeGreaterThan(0);
    for (const { hash, bucket: expected } of signed) {
      expect((hash | 0) % BUCKET_COUNT).not.toBe(expected);
    }
  });
});

describe('properties', () => {
  it('a bucket is an integer in [0, 10000)', () => {
    fc.assert(
      fc.property(anyString, anyString, (salt, subjectId) => {
        const value = bucket(salt, subjectId);
        expect(Number.isInteger(value)).toBe(true);
        expect(value).toBeGreaterThanOrEqual(0);
        expect(value).toBeLessThan(BUCKET_COUNT);
      }),
      { seed: SEED },
    );
  });

  it('is deterministic', () => {
    fc.assert(
      fc.property(anyString, anyString, (salt, subjectId) => {
        expect(bucket(salt, subjectId)).toBe(bucket(salt, subjectId));
      }),
      { seed: SEED },
    );
  });

  it('encodes UTF-8 exactly like TextEncoder, including lone surrogates', () => {
    const encoder = new TextEncoder();
    fc.assert(
      fc.property(anyString, (text) => {
        expect(encodeUtf8(text)).toEqual(encoder.encode(text));
      }),
      { seed: SEED, numRuns: 1000 },
    );
  });

  it('spreads subjects evenly across buckets', () => {
    // 200,000 sequential ids into 100 ranges of 100 buckets: a chi-square statistic for 99 degrees
    // of freedom is about 99 on average and exceeds 150 with a probability below 0.1%.
    const ranges = 100;
    const subjects = 200_000;
    const counts = Array.from({ length: ranges }, () => 0);
    for (let i = 0; i < subjects; i++) {
      const range = Math.floor(bucket('uniformity', `user-${String(i)}`) / (BUCKET_COUNT / ranges));
      counts[range] = (counts[range] ?? 0) + 1;
    }
    const expected = subjects / ranges;
    const chiSquare = counts.reduce((sum, count) => sum + (count - expected) ** 2 / expected, 0);
    expect(chiSquare).toBeLessThan(150);
  });
});

describe('public API', () => {
  it('exports the algorithm version and the bucket count', () => {
    expect(BUCKETING_ALGORITHM).toBe(1);
    expect(BUCKET_COUNT).toBe(10_000);
  });

  it('does not export the hash or the encoder', () => {
    expect(rules).not.toHaveProperty('murmur3');
    expect(rules).not.toHaveProperty('encodeUtf8');
  });
});
