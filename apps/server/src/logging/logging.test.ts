import { Controller, Get, Module, Param } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createTestApp } from '#src/testing/create-test-app.js';
import { captureLogs } from '#src/testing/capture-logs.js';
import { stubTestEnv } from '#src/testing/test-env.js';

@Controller('test/items')
class ItemsController {
  @Get(':id')
  item(@Param('id') id: string): { id: string } {
    return { id };
  }
}

@Module({ controllers: [ItemsController] })
class ItemsModule {}

let app: NestExpressApplication | undefined;
let base: string;
let logs: ReturnType<typeof captureLogs>;

beforeAll(async () => {
  stubTestEnv();
  logs = captureLogs();
  app = await createTestApp({ modules: [ItemsModule] });
  await app.listen(0, '127.0.0.1');
  base = await app.getUrl();
});

afterAll(async () => {
  await app?.close();
  logs.restore();
  vi.unstubAllEnvs();
});

const requestIdOf = (line: Record<string, unknown>): unknown => {
  const req = line['req'];
  return typeof req === 'object' && req !== null && 'id' in req ? req.id : undefined;
};

const requestLine = async (id: string): Promise<Record<string, unknown> | undefined> => {
  await vi.waitFor(() => {
    expect(logs.text()).toContain(id);
  });
  return logs.lines().find((line) => requestIdOf(line) === id);
};

describe('request IDs', () => {
  it('keeps a valid incoming ID and returns it', async () => {
    const response = await fetch(`${base}/readyz`, { headers: { 'x-request-id': 'abc-123' } });
    expect(response.headers.get('x-request-id')).toBe('abc-123');
  });

  it('replaces an invalid incoming ID', async () => {
    const response = await fetch(`${base}/readyz`, { headers: { 'x-request-id': 'abc 123' } });
    expect(response.headers.get('x-request-id')).toMatch(/^[0-9a-f-]{36}$/);
  });
});

describe('request logs', () => {
  it('are not written for health endpoints', async () => {
    const response = await fetch(`${base}/healthz`, {
      headers: { 'x-request-id': 'health-probe' },
    });
    expect(response.status).toBe(200);
    await fetch(`${base}/api/v1/unknown`, { headers: { 'x-request-id': 'after-probe' } });
    await requestLine('after-probe');
    expect(logs.text()).not.toContain('health-probe');
  });

  it('are not written for paths outside /api/v1, which still get a Problem Details 404', async () => {
    const response = await fetch(`${base}/wp-admin`, { headers: { 'x-request-id': 'outside' } });
    expect(response.status).toBe(404);
    expect(response.headers.get('content-type')).toMatch(/^application\/problem\+json/);
    expect(response.headers.get('x-request-id')).toBe('outside');
    await fetch(`${base}/api/v1/unknown`, { headers: { 'x-request-id': 'after-outside' } });
    await requestLine('after-outside');
    expect(logs.text()).not.toContain('"outside"');
  });

  it('carry no host name or process ID', async () => {
    await fetch(`${base}/api/v1/unknown`, { headers: { 'x-request-id': 'no-host' } });
    const line = await requestLine('no-host');
    expect(line).not.toHaveProperty('hostname');
    expect(line).not.toHaveProperty('pid');
  });

  it('hold only the request ID, method, path, route and status', async () => {
    await fetch(`${base}/api/v1/unknown?token=MARKER`, {
      method: 'POST',
      headers: {
        'x-request-id': 'fields',
        'x-api-key': 'MARKER',
        'content-type': 'application/json',
      },
      body: JSON.stringify({ secret: 'MARKER' }),
    });

    const line = await requestLine('fields');

    expect(line?.['req']).toEqual({
      id: 'fields',
      method: 'POST',
      path: '/api/v1/unknown',
    });
    expect(line?.['res']).toEqual({ statusCode: 404 });
    expect(line?.['route']).toBe('/api/v1{/*splat}');
    expect(logs.text()).not.toContain('MARKER');
  });

  it('name the route pattern, not the requested path', async () => {
    await fetch(`${base}/api/v1/test/items/42`, { headers: { 'x-request-id': 'item-42' } });
    const line = await requestLine('item-42');
    expect(line?.['req']).toMatchObject({ path: '/api/v1/test/items/42' });
    expect(line?.['route']).toBe('/api/v1/test/items/:id');
  });
});
