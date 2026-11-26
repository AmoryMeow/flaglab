# @flaglab/server

The Flaglab REST API, a NestJS 11 application on the Express adapter.

## Running

```sh
npm run dev      # builds, then rebuilds and restarts on every change
npm run build && npm start
```

Both read the root `.env` when it exists; see `.env.example` for the variables. The server refuses to start when a variable is invalid and names it in the error.

The server needs PostgreSQL and a Redis-compatible server (see "Local services" in the root README), but it starts while either is down, reconnects when it comes back and reports it on `/readyz`.

## Database

```sh
npm run db:generate                   # after a change in src/db/schema/: write a migration to drizzle/
npm run build && npm run db:migrate   # apply the migrations not yet applied to DATABASE_URL
```

The server never migrates on startup. `db:migrate` runs the built `dist/db/migrate.js`, reads only `DATABASE_URL` and needs no `drizzle-kit`. Schema files in `src/db/schema/` use relative imports, never `#src`: `drizzle-kit` loads them without the server's import conditions.

## API

API routes live under `/api/v1`. The OpenAPI 3.0 document is served at `GET /api/v1/openapi.json`; it describes the API routes and the Problem Details schema, and leaves out the health endpoints and itself. Swagger UI is not served.

A request body, query or path parameter is validated when its type is a DTO made with `createZodDto` from `nestjs-zod`; the same schema describes it in the OpenAPI document. An invalid value is answered as `VALIDATION_FAILED`.

## Health endpoints

They live outside `/api/v1`.

- `GET /healthz`: the process is alive. It never checks dependencies.
- `GET /readyz`: the server can take traffic. It runs `SELECT 1` on PostgreSQL and `PING` on Redis, each within 1 second, and answers `200` when both pass and `503` otherwise, with `Cache-Control: no-store`:

  ```json
  { "ready": false, "checks": { "postgres": "ok", "redis": "down" } }
  ```

  The result is reused for 5 seconds, so frequent requests do not load the database. A check that changes state is logged once.

## Logs

Every line is JSON on standard output. A request line holds only the request ID, method, path without the query string, route pattern, status and duration: no headers, IP addresses, query strings or bodies. Requests to the health endpoints and to paths outside `/api/v1` are not logged; the latter still get a Problem Details 404.

Each request has an ID: an incoming `X-Request-Id` of at most 128 characters of `[A-Za-z0-9._-]` is kept, otherwise one is generated. It is returned in the `X-Request-Id` response header and appears in every log line of the request.

## Errors

Every error is answered as Problem Details (RFC 9457) with `Content-Type: application/problem+json`:

```json
{
  "type": "about:blank",
  "title": "Bad Request",
  "status": 400,
  "code": "VALIDATION_FAILED",
  "requestId": "3d7588f2-f919-449c-93f6-269fdf12f8fb",
  "errors": [
    {
      "pointer": "#/flags/0/key",
      "code": "TOO_SMALL",
      "detail": "Too small: expected string to have >=1 characters"
    }
  ]
}
```

`code` is stable and machine-readable: `VALIDATION_FAILED`, `NOT_FOUND`, `MALFORMED_JSON`, `PAYLOAD_TOO_LARGE`, `INTERNAL_ERROR`, and `HTTP_ERROR` for other statuses. A field error's `code` is the Zod issue code in UPPER_SNAKE_CASE (`too_small` → `TOO_SMALL`). New codes may appear, so a client must handle a code it does not know. An unexpected error answers 500 without its message, which is logged with its stack instead. A failed query is logged with its SQL text and placeholders, never its parameters; an error from PostgreSQL is logged by its SQLSTATE code and the table, column and constraint names, since its message may quote the rejected value.

## Notes for contributors

- The server is built with `tsc`, not the Nest CLI, and runs as ES modules.
- Dependency injection reads constructor parameter types from decorator metadata, so a class that is injected must be imported with a plain `import`, never `import type`. A dependency typed by an interface or type alias needs `@Inject(token)`.
- Import cycles between files are lint errors: under ES modules a cycle between injected classes fails at startup.
- `buildOpenApiDocument(app)` builds the document from an application that is not listening, so a script can write it out without a port, database or Valkey.
- Server-Sent Events work on the Express adapter: a route with `@Sse()` streams each event as it is emitted.
- Inject the logger as `PinoLogger` and call `setContext`; `@InjectPinoLogger` works only when the file using it loads before the logging module.
- Unit tests build the application with `createTestApp` from `src/testing/`, which replaces the PostgreSQL pool and the Redis client with stand-ins, so `npm test` needs no Docker.
- Integration tests (`*.int.test.ts`) need Docker: `npm run test:integration` starts PostgreSQL and Valkey from the images in `compose.yaml`. Each test file gets its own migrated database and a Redis key prefix from `testServices()`; `stubIntegrationEnv()` points the application at them. With a rootless Docker such as Colima or Podman, set `DOCKER_HOST`, and `TESTCONTAINERS_RYUK_DISABLED=true` if Ryuk, which removes the containers after a crash, cannot start.
