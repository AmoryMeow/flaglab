import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { fieldErrors, ProblemException, problemOf } from '#src/errors/problem.js';

describe('fieldErrors', () => {
  it('escapes ~ and / in a JSON Pointer', () => {
    const result = z.object({ 'a/b': z.object({ 'c~d': z.string() }) }).safeParse({ 'a/b': {} });
    expect(result.success || fieldErrors(result.error)).toEqual([
      { pointer: '#/a~1b/c~0d', code: 'INVALID_TYPE', detail: expect.any(String) },
    ]);
  });

  it('percent-encodes a pointer, which is a URI fragment', () => {
    const result = z.object({ 'a b': z.string() }).safeParse({});
    expect(result.success || fieldErrors(result.error)[0]?.pointer).toBe('#/a%20b');
  });

  it('points at the whole document for a problem with the root', () => {
    const result = z.string().safeParse(1);
    expect(result.success || fieldErrors(result.error)[0]?.pointer).toBe('#');
  });
});

describe('problemOf', () => {
  it('adds extension members, which never replace a standard member', () => {
    expect(
      problemOf(
        409,
        'VERSION_CONFLICT',
        'r',
        {},
        { currentVersion: 4, code: 'OTHER', status: 200 },
      ),
    ).toEqual({
      type: 'about:blank',
      title: 'Conflict',
      status: 409,
      code: 'VERSION_CONFLICT',
      requestId: 'r',
      currentVersion: 4,
    });
  });

  it('takes the title from the status', () => {
    expect(problemOf(404, 'NOT_FOUND', 'r')).toEqual({
      type: 'about:blank',
      title: 'Not Found',
      status: 404,
      code: 'NOT_FOUND',
      requestId: 'r',
    });
  });

  it('falls back to a generic title for a status without one', () => {
    expect(problemOf(599, 'HTTP_ERROR', 'r').title).toBe('Error');
  });
});

describe('ProblemException', () => {
  it('uses the code as its message when it has no detail', () => {
    expect(new ProblemException(409, 'CONFLICT').message).toBe('CONFLICT');
  });
});
