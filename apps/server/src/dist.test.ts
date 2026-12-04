import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { expect, it } from 'vitest';
import { TEST_ENV } from '#src/testing/test-env.js';

// Inside Vitest, #src resolves to the sources; only plain Node runs what tsc built.
const builtApp = new URL('../dist/app.js', import.meta.url).href;
const script = `
const { createApp } = await import(${JSON.stringify(builtApp)});
const app = await createApp();
await app.listen(0, '127.0.0.1');
const response = await fetch(\`\${await app.getUrl()}/healthz\`);
console.log('RESULT ' + JSON.stringify(await response.json()));
await app.close();
`;

// Starting a Node process with the whole built server takes about 3 s, and longer while the other
// test files run in parallel.
it('the built application injects its providers', { timeout: 20_000 }, async () => {
  const { PORT: _port, LOG_LEVEL: _logLevel, NODE_OPTIONS: _options, ...env } = process.env;
  const { stdout } = await promisify(execFile)(
    process.execPath,
    ['--input-type=module', '-e', script],
    { env: { ...env, ...TEST_ENV } },
  );
  const result = stdout.split('\n').find((line) => line.startsWith('RESULT '));
  expect(JSON.parse(result?.slice('RESULT '.length) ?? 'null')).toEqual({ status: 'ok' });
});
