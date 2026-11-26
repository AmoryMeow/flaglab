import { Body, Controller, Get, HttpException, Module, Post } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { DrizzleQueryError } from 'drizzle-orm';
import { DatabaseError } from 'pg';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { createZodDto } from 'nestjs-zod';
import { createTestApp } from '#src/testing/create-test-app.js';
import { captureLogs } from '#src/testing/capture-logs.js';
import { stubTestEnv } from '#src/testing/test-env.js';

const flagSchema = z.strictObject({ flags: z.array(z.object({ key: z.string().min(1) })) });

class FlagsDto extends createZodDto(flagSchema) {}

class BrokenDto extends createZodDto(
  z.object({ name: z.string() }).transform((): { name: string } => {
    throw new Error('MARKER-transform');
  }),
) {}

@Controller('test')
class ThrowingController {
  @Post('validate')
  validate(@Body() body: FlagsDto): FlagsDto {
    return body;
  }

  @Post('broken')
  broken(@Body() body: BrokenDto): BrokenDto {
    return body;
  }

  @Get('stored')
  stored(): unknown {
    return z.object({ version: z.number() }).parse({ version: 'corrupted' });
  }

  @Get('teapot')
  teapot(): never {
    throw new HttpException('internal teapot detail', 418);
  }

  @Get('crash')
  crash(): never {
    throw Object.assign(new Error('database password is hunter2'), {
      detail: 'Key (email)=(anna@example.com) already exists.',
    });
  }

  @Get('query')
  query(): never {
    // PostgreSQL quotes the rejected parameter in this message.
    const driverError = Object.assign(
      new DatabaseError('invalid input syntax for type uuid: "QUERY-PARAM-MARKER"', 0, 'error'),
      { code: '22P02', detail: 'QUERY-DETAIL-MARKER' },
    );
    throw new DrizzleQueryError('select $1::uuid', ['QUERY-PARAM-MARKER'], driverError);
  }
}

@Module({ controllers: [ThrowingController] })
class ThrowingModule {}

let app: NestExpressApplication | undefined;
let base: string;
let logs: ReturnType<typeof captureLogs>;

beforeAll(async () => {
  stubTestEnv();
  logs = captureLogs();
  app = await createTestApp({ modules: [ThrowingModule] });
  await app.listen(0, '127.0.0.1');
  base = await app.getUrl();
});

afterAll(async () => {
  await app?.close();
  logs.restore();
  vi.unstubAllEnvs();
});

const logged = (): string | undefined =>
  logs
    .text()
    .split('\n')
    .find((line) => line.includes('Unexpected error') && line.includes('crash-1'));

const loggedFor = (requestId: string): string | undefined =>
  logs
    .text()
    .split('\n')
    .find((line) => line.includes('Unexpected error') && line.includes(requestId));

const post = (path: string, body: string): Promise<Response> =>
  fetch(`${base}${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-request-id': 'req-1' },
    body,
  });

describe('Problem Details', () => {
  it('answer an unknown route with 404 NOT_FOUND', async () => {
    const response = await fetch(`${base}/nothing`, { headers: { 'x-request-id': 'req-1' } });
    expect(response.status).toBe(404);
    expect(response.headers.get('content-type')).toMatch(/^application\/problem\+json/);
    expect(await response.json()).toEqual({
      type: 'about:blank',
      title: 'Not Found',
      status: 404,
      code: 'NOT_FOUND',
      requestId: 'req-1',
    });
  });

  it('answer malformed JSON with 400 MALFORMED_JSON, without quoting the body', async () => {
    const response = await post('/api/v1/test/validate', '{"secret": hunter2}');
    expect(response.status).toBe(400);
    expect(response.headers.get('x-request-id')).toBe('req-1');
    const text = await response.text();
    expect(JSON.parse(text)).toMatchObject({
      code: 'MALFORMED_JSON',
      status: 400,
      requestId: 'req-1',
    });
    expect(text).not.toContain('hunter2');
  });

  it('answer a body over the limit with 413 PAYLOAD_TOO_LARGE', async () => {
    const response = await post(
      '/api/v1/test/validate',
      JSON.stringify({ padding: 'x'.repeat(200_000) }),
    );
    expect(response.status).toBe(413);
    expect(await response.json()).toMatchObject({ code: 'PAYLOAD_TOO_LARGE', requestId: 'req-1' });
  });

  it('answer another rejected body with its client error', async () => {
    const response = await fetch(`${base}/api/v1/test/validate`, {
      method: 'POST',
      headers: { 'content-type': 'application/json; charset=latin1' },
      body: '{}',
    });
    expect(response.status).toBe(415);
    expect(await response.json()).toMatchObject({ code: 'HTTP_ERROR' });
  });

  it('list invalid fields with a JSON Pointer and a code, without the received value', async () => {
    const response = await post(
      '/api/v1/test/validate',
      JSON.stringify({ flags: [{ key: '' }, { key: 7 }] }),
    );
    expect(response.status).toBe(400);
    const problem: unknown = await response.json();
    expect(problem).toMatchObject({
      code: 'VALIDATION_FAILED',
      errors: [
        { pointer: '#/flags/0/key', code: 'TOO_SMALL' },
        { pointer: '#/flags/1/key', code: 'INVALID_TYPE' },
      ],
    });
  });

  it('answer other HTTP errors with HTTP_ERROR and no message', async () => {
    const response = await fetch(`${base}/api/v1/test/teapot`);
    const text = await response.text();

    expect(response.status).toBe(418);

    expect(JSON.parse(text)).toMatchObject({ code: 'HTTP_ERROR', title: "I'm a Teapot" });
    expect(text).not.toContain('internal teapot detail');
  });

  it('never echo unknown keys, which are client input', async () => {
    const response = await post('/api/v1/test/validate', JSON.stringify({ flags: [], MARKER: 1 }));
    const text = await response.text();
    expect(JSON.parse(text)).toMatchObject({
      errors: [{ pointer: '#', code: 'UNRECOGNIZED_KEYS', detail: 'Unrecognized key' }],
    });
    expect(text).not.toContain('MARKER');
  });

  it('answer invalid data of the server itself as an internal error, not a validation error', async () => {
    const response = await fetch(`${base}/api/v1/test/stored`);
    expect(response.status).toBe(500);
    expect(await response.json()).toMatchObject({ code: 'INTERNAL_ERROR' });
  });

  it('answer a schema that throws something other than a ZodError as an internal error', async () => {
    const response = await post('/api/v1/test/broken', JSON.stringify({ name: 'a' }));
    const text = await response.text();
    expect(response.status).toBe(500);
    expect(JSON.parse(text)).toMatchObject({ code: 'INTERNAL_ERROR' });
    expect(text).not.toContain('MARKER');
  });

  it('answer an unexpected error with 500 and log it with its stack', async () => {
    const response = await fetch(`${base}/api/v1/test/crash`, {
      headers: { 'x-request-id': 'crash-1' },
    });
    const text = await response.text();
    expect(response.status).toBe(500);
    expect(JSON.parse(text)).toMatchObject({ code: 'INTERNAL_ERROR', requestId: 'crash-1' });
    expect(text).not.toContain('hunter2');
    await vi.waitFor(() => {
      expect(logged()).toBeDefined();
    });
    expect(logged()).toContain('database password is hunter2');
    expect(logged()).toContain('"stack"');
    expect(logged()).not.toContain('anna@example.com');
  });

  it('log a failed query without its parameters or the driver detail', async () => {
    const response = await fetch(`${base}/api/v1/test/query`, {
      headers: { 'x-request-id': 'query-1' },
    });
    expect(response.status).toBe(500);
    await vi.waitFor(() => {
      expect(loggedFor('query-1')).toBeDefined();
    });
    const line = loggedFor('query-1') ?? '';
    expect(JSON.parse(line)).toMatchObject({
      err: {
        type: 'DrizzleQueryError',
        query: 'select $1::uuid',
        cause: { type: 'DatabaseError', code: '22P02' },
      },
    });
    expect(logs.text()).not.toMatch(/QUERY-(PARAM|DETAIL)-MARKER/);
  });
});
