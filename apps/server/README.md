# @flaglab/server

The Flaglab REST API, a NestJS 11 application on the Express adapter.

## Running

```sh
npm run dev      # builds, then rebuilds and restarts on every change
npm run build && npm start
```

Both read the root `.env` when it exists; see `.env.example` for the variables. The server refuses to start when a variable is invalid and names it in the error.

## Health endpoints

- `GET /healthz`: the process is alive. It never checks dependencies.
- `GET /readyz`: the server can take traffic.

## Notes for contributors

- The server is built with `tsc`, not the Nest CLI, and runs as ES modules.
- Dependency injection reads constructor parameter types from decorator metadata, so a class that is injected must be imported with a plain `import`, never `import type`. A dependency typed by an interface or type alias needs `@Inject(token)`.
- Import cycles between files are lint errors: under ES modules a cycle between injected classes fails at startup.
