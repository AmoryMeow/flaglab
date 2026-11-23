import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { flagConfigSchema } from '@flaglab/contracts';
import * as prettier from 'prettier';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import type { EvaluationFixtures } from './evaluation-fixtures.js';
import { evaluationFixturesSchema } from './evaluation-fixtures.js';

const fixturesDir = new URL('../packages/rules/fixtures/', import.meta.url);
const schemaFile = new URL('evaluation.schema.json', fixturesDir);
const readJson = (url: URL): unknown => JSON.parse(readFileSync(url, 'utf8'));

const files = readdirSync(fixturesDir).filter((name) => /^evaluation-v\d+\.json$/.test(name));

const bucketVectorSchema = z.object({ salt: z.string(), subjectId: z.string(), bucket: z.int() });
const bucketVectors = z
  .object({ bucketVectors: z.array(bucketVectorSchema) })
  .parse(readJson(new URL('bucketing.json', fixturesDir))).bucketVectors;

// The salt and subject a case is bucketed with, read from its flag as ADR 0002 specifies.
function bucketedPair(fixtures: EvaluationFixtures, testCase: EvaluationFixtures['cases'][number]) {
  const flag = flagConfigSchema.parse(
    fixtures.configurations[testCase.configuration]?.flags[testCase.flagKey],
  );
  const { expected } = testCase;
  const ruleId = 'ruleId' in expected ? expected.ruleId : undefined;
  const outcome =
    ruleId === undefined
      ? flag.defaultOutcome
      : flag.rules.find((rule) => rule.id === ruleId)?.outcome;
  if (outcome?.kind !== 'rollout') {
    throw new Error(`${testCase.name}: a bucket without a rollout`);
  }
  return { salt: outcome.salt ?? flag.salt, subjectId: testCase.context[outcome.bucketingKey] };
}

describe('evaluation fixtures', () => {
  it('include the file for format version 1', () => {
    expect(files).toContain('evaluation-v1.json');
  });

  it('match the committed JSON Schema, generated from the Zod schema', async () => {
    const options = await prettier.resolveConfig(schemaFile);
    const generated = await prettier.format(
      JSON.stringify(z.toJSONSchema(evaluationFixturesSchema)),
      { ...options, parser: 'json' },
    );
    await expect(generated).toMatchFileSnapshot(fileURLToPath(schemaFile));
  });

  describe.each(files)('%s', (file) => {
    const fixtures = evaluationFixturesSchema.parse(readJson(new URL(file, fixturesDir)));

    it('declare the format version of their file name', () => {
      expect(file).toBe(`evaluation-v${fixtures.supportedFormatVersion}.json`);
    });

    it('have unique case names and known configurations', () => {
      const names = fixtures.cases.map((testCase) => testCase.name);
      expect(new Set(names).size).toBe(names.length);
      for (const testCase of fixtures.cases) {
        expect(Object.keys(fixtures.configurations)).toContain(testCase.configuration);
      }
    });

    it('take every bucket from the bucketing vectors', () => {
      const bucketed = fixtures.cases.filter((testCase) => 'bucket' in testCase.expected);
      expect(bucketed.length).toBeGreaterThan(0);
      for (const testCase of bucketed) {
        const pair = bucketedPair(fixtures, testCase);
        const vector = bucketVectors.find(
          ({ salt, subjectId }) => salt === pair.salt && subjectId === pair.subjectId,
        );
        expect(vector, `${testCase.name}: no vector for ${JSON.stringify(pair)}`).toBeDefined();
        expect(testCase.expected).toHaveProperty('bucket', vector?.bucket);
      }
    });
  });
});
