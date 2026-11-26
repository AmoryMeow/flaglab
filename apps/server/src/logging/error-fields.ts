import { DrizzleQueryError } from 'drizzle-orm';
import { DatabaseError } from 'pg';

// pino's default copies every property of an error, such as a database error's `detail` with the
// row it rejected.
// pino-http hands serializers its standard serialization, which keeps the original in `raw`.
export const errorFields = (serialized: unknown): object => {
  const error: unknown =
    typeof serialized === 'object' && serialized !== null
      ? (Reflect.get(serialized, 'raw') ?? serialized)
      : serialized;
  if (error instanceof DrizzleQueryError) {
    // Drizzle writes the query parameters, which carry user data, into its message and stack.
    return {
      type: 'DrizzleQueryError',
      query: error.query,
      stack: framesOf(error.stack),
      cause: errorFields(error.cause),
    };
  }
  if (error instanceof DatabaseError) {
    // PostgreSQL quotes the rejected value in some messages, such as invalid input for a uuid,
    // and its stack starts with the message.
    return {
      type: 'DatabaseError',
      code: error.code,
      table: error.table,
      column: error.column,
      constraint: error.constraint,
    };
  }
  if (!(error instanceof Error)) {
    return { type: typeof error };
  }
  const code: unknown = Reflect.get(error, 'code');
  return {
    type: error.name,
    ...(typeof code === 'string' ? { code } : {}),
    message: error.message,
    stack: error.stack,
  };
};

function framesOf(stack: string | undefined): string | undefined {
  return stack
    ?.split('\n')
    .filter((line) => line.trimStart().startsWith('at '))
    .join('\n');
}
