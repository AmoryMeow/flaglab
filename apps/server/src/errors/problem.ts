import { STATUS_CODES } from 'node:http';
import { z, type ZodError } from 'zod';

// Loose objects: RFC 9457 lets a problem carry extension members, and a client ignores those it
// does not know.
const fieldErrorSchema = z.looseObject({
  pointer: z
    .string()
    .meta({ description: 'JSON Pointer to the invalid field, such as #/flags/0/key' }),
  code: z
    .string()
    .meta({ description: 'Zod issue code in UPPER_SNAKE_CASE, such as INVALID_FORMAT' }),
  detail: z.string(),
});

export const problemSchema = z
  .looseObject({
    type: z.literal('about:blank'),
    title: z.string(),
    status: z.int().min(100).max(599),
    code: z.string().meta({
      description:
        'Stable machine-readable code in UPPER_SNAKE_CASE, such as VALIDATION_FAILED or NOT_FOUND',
    }),
    requestId: z.string(),
    detail: z.string().optional(),
    errors: z.array(fieldErrorSchema).optional(),
  })
  .meta({
    id: 'Problem',
    description:
      'Problem Details (RFC 9457). New values of `code` and of the field codes in `errors` may ' +
      'appear in a minor version, so a client must handle a code it does not know.',
  });

export type FieldError = z.infer<typeof fieldErrorSchema>;

export type Problem = z.infer<typeof problemSchema>;

/** Extension members of a problem, such as `currentVersion`; they never replace a standard one. */
export type ProblemMembers = Record<string, string | number | boolean>;

export class ProblemException extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    readonly detail?: string,
    readonly members: ProblemMembers = {},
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
  members: ProblemMembers = {},
): Problem {
  return {
    ...members,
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
