import { createApp } from '#src/app.js';
import { CONFIG } from '#src/config/config.module.js';
import type { Env } from '#src/config/env.js';

const app = await createApp();

const config = app.get<Env>(CONFIG);
await app.listen(config.PORT);
