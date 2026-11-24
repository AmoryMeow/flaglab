import { z } from 'zod';

const LOG_LEVELS = ['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'] as const;

// An empty line such as `PORT=` in .env means the variable is not set.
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
});

export type Env = z.infer<typeof envSchema>;

export class InvalidConfigError extends Error {
  override readonly name = 'InvalidConfigError';
}

// Names the variable and what is wrong, never its value: the environment also holds secrets.
export function parseEnv(source: Readonly<Record<string, string | undefined>>): Env {
  const result = envSchema.safeParse(source);
  if (result.success) {
    return result.data;
  }
  const problems = result.error.issues.map(
    (issue) => `  ${issue.path.join('.')}: ${issue.message}`,
  );
  throw new InvalidConfigError(`Invalid configuration:\n${problems.join('\n')}`);
}
