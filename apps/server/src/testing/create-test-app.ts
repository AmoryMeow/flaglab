import { EventEmitter } from 'node:events';
import type { Type } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import { APP_OPTIONS, configureApp, createAdapter } from '#src/app.js';
import { AppModule } from '#src/app.module.js';
import { PG_POOL } from '#src/db/database.module.js';
import { REDIS } from '#src/redis/redis.module.js';
import { REDIS_SUBSCRIBER } from '#src/revisions/revision-subscriber.js';

// Healthy stand-ins with only what the server calls, so unit tests open no connection.
function fakePool(): EventEmitter {
  return Object.assign(new EventEmitter(), {
    query: () => Promise.resolve({ rows: [] }),
    end: () => Promise.resolve(),
  });
}

function fakeRedis(): EventEmitter {
  return Object.assign(new EventEmitter(), {
    status: 'ready',
    connect: () => Promise.resolve(),
    ping: () => Promise.resolve('PONG'),
    publish: () => Promise.resolve(0),
    quit: () => Promise.resolve('OK'),
    disconnect: () => undefined,
  });
}

function fakeSubscriber(): EventEmitter {
  return Object.assign(new EventEmitter(), {
    connect: () => Promise.resolve(),
    subscribe: () => Promise.resolve(1),
    unsubscribe: () => Promise.resolve(0),
    disconnect: () => undefined,
  });
}

// Tests pass extra modules, such as routes that throw, next to the real application.
export async function createTestApp(
  options: { modules?: Type[] } = {},
): Promise<NestExpressApplication> {
  const moduleRef = await Test.createTestingModule({
    imports: [AppModule, ...(options.modules ?? [])],
  })
    .overrideProvider(PG_POOL)
    .useValue(fakePool())
    .overrideProvider(REDIS)
    .useValue(fakeRedis())
    .overrideProvider(REDIS_SUBSCRIBER)
    .useValue(fakeSubscriber())
    .compile();
  return configureApp(
    moduleRef.createNestApplication<NestExpressApplication>(createAdapter(), APP_OPTIONS),
  );
}
