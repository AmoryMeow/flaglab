import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { expect, it } from 'vitest';

// Vitest compiles decorators with Oxc and resolves #src imports to the sources, so only plain Node
// runs the modules tsc built. This checks that tsc's decorator metadata is enough for injection.
const builtApp = new URL('../dist/app.js', import.meta.url).href;
const script = `
const { createApp } = await import(${JSON.stringify(builtApp)});
const app = await createApp();
await app.listen(0, '127.0.0.1');
const response = await fetch(\`\${await app.getUrl()}/readyz\`);
console.log('RESULT ' + JSON.stringify(await response.json()));
await app.close();
`;

it('the built application injects its providers', async () => {
  const { PORT: _port, LOG_LEVEL: _logLevel, NODE_OPTIONS: _options, ...env } = process.env;
  const { stdout } = await promisify(execFile)(
    process.execPath,
    ['--input-type=module', '-e', script],
    { env },
  );
  const result = stdout.split('\n').find((line) => line.startsWith('RESULT '));
  expect(JSON.parse(result?.slice('RESULT '.length) ?? 'null')).toEqual({ ready: true });
});
