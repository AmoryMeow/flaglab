import { DrizzleQueryError } from 'drizzle-orm';
import { DatabaseError } from 'pg';
import { describe, expect, it } from 'vitest';
import { errorFields } from '#src/logging/error-fields.js';

const rejectedValue = (): DatabaseError =>
  Object.assign(
    new DatabaseError('invalid input syntax for type uuid: "MARKER-value"', 0, 'error'),
    {
      code: '22P02',
      detail: 'MARKER-detail',
    },
  );

describe('logged error fields', () => {
  it('keep the query of a failed query, never its parameters', () => {
    const error = new DrizzleQueryError('select $1::uuid', ['MARKER-param'], rejectedValue());
    const fields = errorFields(error);
    expect(fields).toMatchObject({
      type: 'DrizzleQueryError',
      query: 'select $1::uuid',
      stack: expect.stringContaining(' at '),
      cause: { type: 'DatabaseError', code: '22P02' },
    });
    expect(JSON.stringify(fields)).not.toContain('MARKER');
  });

  it('keep the code and names of a PostgreSQL error, never its message or detail', () => {
    const error = Object.assign(new DatabaseError('duplicate key value: MARKER', 0, 'error'), {
      code: '23505',
      table: 'projects',
      constraint: 'projects_key_unique',
      detail: 'Key (key)=(MARKER) already exists.',
    });
    expect(errorFields(error)).toEqual({
      type: 'DatabaseError',
      code: '23505',
      table: 'projects',
      column: undefined,
      constraint: 'projects_key_unique',
    });
  });

  it('keep the code, message and stack of other errors', () => {
    const error = Object.assign(new Error('connect ECONNREFUSED 127.0.0.1:5432'), {
      code: 'ECONNREFUSED',
    });
    expect(errorFields(error)).toEqual({
      type: 'Error',
      code: 'ECONNREFUSED',
      message: 'connect ECONNREFUSED 127.0.0.1:5432',
      stack: error.stack,
    });
  });

  it('keep only the type of a thrown value that is not an error', () => {
    expect(errorFields('MARKER')).toEqual({ type: 'string' });
  });
});
