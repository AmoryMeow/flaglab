import { createApp } from '#src/app.js';
import { CONFIG } from '#src/config/config.module.js';
import { type Env, InvalidConfigError } from '#src/config/env.js';

try {
  const app = await createApp();
  const config = app.get<Env>(CONFIG);
  await app.listen(config.PORT);
} catch (error) {
  // The logger needs the configuration, so a configuration error is printed plainly, without a stack.
  if (!(error instanceof InvalidConfigError)) {
    throw error;
  }
  process.stderr.write(`${error.message}\n`);
  process.exitCode = 1;
}
