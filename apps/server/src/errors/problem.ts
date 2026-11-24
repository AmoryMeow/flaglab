import { STATUS_CODES } from 'node:http';
import type { ZodError } from 'zod';

export type FieldError = { pointer: string; code: string; detail: string };

export type Problem = {
  type: 'about:blank';
  title: string;
  status: number;
  code: string;
  requestId: string;
  detail?: string;
  errors?: FieldError[];
};

export class ProblemException extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    readonly detail?: string,
  ) {
    super(detail ?? code);
  }
}

// Thrown for invalid input from a request. A ZodError from the server's own data is a bug, not the
// client's fault, so it is not answered as a validation error.
export class RequestValidationException extends Error {
  constructor(readonly zodError: ZodError) {
    super('Request validation failed');
  }
}

export function problemOf(
  status: number,
  code: string,
  requestId: string,
  extra: Pick<Problem, 'detail' | 'errors'> = {},
): Problem {
  return {
    type: 'about:blank',
    title: STATUS_CODES[status] ?? 'Error',
    status,
    code,
    requestId,
    ...extra,
  };
}

// A JSON Pointer in a URI fragment (RFC 6901, section 6).
const escapeToken = (token: PropertyKey): string =>
  encodeURIComponent(String(token).replaceAll('~', '~0').replaceAll('/', '~1'));

export function fieldErrors(error: ZodError): FieldError[] {
  return error.issues.map((issue) => ({
    pointer: ['#', ...issue.path.map(escapeToken)].join('/'),
    code: issue.code.toUpperCase(),
    // Zod's message for unknown keys lists them, and they are client input.
    detail: issue.code === 'unrecognized_keys' ? 'Unrecognized key' : issue.message,
  }));
}
