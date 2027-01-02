# Flaglab

Self-hostable feature flags, access control and A/B testing.

> Work in progress.

## Development

### Prerequisites

- Node.js 26 (the version is pinned in [`.nvmrc`](.nvmrc); with nvm, run `nvm use`)
- npm 11

`npm install` stops with an error on other major versions. It also installs the Git hooks that format, lint and check commit messages.

### Install

```sh
npm install
```

### Local services

The server needs PostgreSQL and a Redis-compatible server. `compose.yaml` runs PostgreSQL 18 and [Valkey](https://valkey.io) in Docker; the apps themselves run on the host.

You need a Docker engine with Compose v2: Docker Desktop (a paid subscription is required in companies with more than 250 employees or more than $10 million in annual revenue), OrbStack (free for personal use) or Colima (free).

```sh
cp .env.example .env          # once; edit the ports if 5432 or 6379 are taken
docker compose up --wait      # start and wait until both services are healthy
docker compose stop           # stop, keeping the data
docker compose down --volumes # stop and delete all local data
```

With the services running, apply the database migrations, and again whenever new ones arrive:

```sh
npm run build && npm run db:migrate -w @flaglab/server
```

- Ports are bound to `127.0.0.1` only. If you change `POSTGRES_PORT` or `VALKEY_PORT` in `.env`, change the port in `DATABASE_URL` or `REDIS_URL` as well.
- After a major PostgreSQL upgrade in `compose.yaml`, the old data cannot be read: reset it with `docker compose down --volumes`.
- Any Redis-compatible server works instead of Valkey, including Redis itself: point `REDIS_URL` at it.

### Common commands

Run from the repository root. [Turborepo](https://turborepo.com) runs each task in every workspace that defines it, in dependency order, and skips tasks whose inputs have not changed.

| Command                    | What it does                              |
| -------------------------- | ----------------------------------------- |
| `npm run build`            | Compile all packages to `dist/`           |
| `npm run typecheck`        | Type-check sources and tests              |
| `npm run lint`             | Lint all workspaces and root files        |
| `npm test`                 | Run tests with coverage                   |
| `npm run test:integration` | Run integration tests; needs Docker       |
| `npm run test:browser`     | Run component stories in Chromium         |
| `npm run format`           | Format all files                          |
| `npx vitest`               | Run tests of all workspaces in watch mode |

To run a task in one workspace only, pass a filter:

```sh
npx turbo run test --filter=@flaglab/rules
```

## Roadmap

See [docs/ROADMAP.md](docs/ROADMAP.md).

## License

TBD
