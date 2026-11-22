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

### Common commands

Run from the repository root. [Turborepo](https://turborepo.com) runs each task in every workspace that defines it, in dependency order, and skips tasks whose inputs have not changed.

| Command             | What it does                              |
| ------------------- | ----------------------------------------- |
| `npm run build`     | Compile all packages to `dist/`           |
| `npm run typecheck` | Type-check sources and tests              |
| `npm run lint`      | Lint all workspaces and root files        |
| `npm test`          | Run tests with coverage                   |
| `npm run format`    | Format all files                          |
| `npx vitest`        | Run tests of all workspaces in watch mode |

To run a task in one workspace only, pass a filter:

```sh
npx turbo run test --filter=@flaglab/rules
```

## Roadmap

See [docs/ROADMAP.md](docs/ROADMAP.md).

## License

TBD
