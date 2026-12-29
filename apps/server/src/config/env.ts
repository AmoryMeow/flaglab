import { z } from 'zod';

const LOG_LEVELS = ['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'] as const;

const unsetIfEmpty = (value: unknown): unknown => (value === '' ? undefined : value);

const envSchema = z.object({
  PORT: z.preprocess(
    unsetIfEmpty,
    z
      .string()
      .regex(/^\d+$/, 'expected a whole number')
      .transform(Number)
      .pipe(z.number().min(1).max(65535))
      .default(3000),
  ),
  LOG_LEVEL: z.preprocess(unsetIfEmpty, z.enum(LOG_LEVELS).default('info')),
  DATABASE_URL: z.preprocess(unsetIfEmpty, z.url({ protocol: /^postgres(ql)?$/, hostname: /./ })),
  REDIS_URL: z.preprocess(unsetIfEmpty, z.url({ protocol: /^rediss?$/, hostname: /./ })),
  // Client keys are public, so this bounds what one instance holds open; above it a stream is
  // refused with 503 (ADR 0008).
  SDK_STREAM_LIMIT: z.preprocess(
    unsetIfEmpty,
    z
      .string()
      .regex(/^\d+$/, 'expected a whole number')
      .transform(Number)
      .pipe(z.number().min(1))
      .default(10_000),
  ),
});

export type Env = z.infer<typeof envSchema>;

export class InvalidConfigError extends Error {
  override readonly name = 'InvalidConfigError';
}

// Never the value: the environment also holds secrets.
function parseWith<T extends z.ZodType>(
  schema: T,
  source: Readonly<Record<string, string | undefined>>,
): z.output<T> {
  const result = schema.safeParse(source);
  if (result.success) {
    return result.data;
  }
  const problems = result.error.issues.map(
    (issue) => `  ${issue.path.join('.')}: ${issue.message}`,
  );
  throw new InvalidConfigError(`Invalid configuration:\n${problems.join('\n')}`);
}

export function parseEnv(source: Readonly<Record<string, string | undefined>>): Env {
  return parseWith(envSchema, source);
}

export function parseMigrationEnv(
  source: Readonly<Record<string, string | undefined>>,
): Pick<Env, 'DATABASE_URL'> {
  return parseWith(envSchema.pick({ DATABASE_URL: true }), source);
}
