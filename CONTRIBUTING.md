# Contributing to Flaglab

These are the rules the project is built by. They apply to every change, including changes made by maintainers.

## Current phase: pre-1.0

Until the first public release, the project runs a lighter version of these rules. Everything below this section describes the full process; this table says what applies now.

| Rule                                                                                                          | Status before 1.0                                                                                                                                                                                                            |
| ------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Branch → pull request → green CI → merge into `main`                                                          | **Applies.** Maintainers may merge their own PRs after a self-review of the diff.                                                                                                                                            |
| Conventional Commits (commitlint)                                                                             | **Applies.**                                                                                                                                                                                                                 |
| CI: format, lint, typecheck, unit and integration tests, build                                                | **Applies.**                                                                                                                                                                                                                 |
| Tests for `rules` and `stats`, server authorization tests                                                     | **Applies**, including coverage thresholds for `rules` and `stats`.                                                                                                                                                          |
| Database migration rules                                                                                      | **Applies.**                                                                                                                                                                                                                 |
| ADRs                                                                                                          | **Applies** for decisions that are hard to reverse; a short ADR is enough.                                                                                                                                                   |
| Issues                                                                                                        | **Simplified:** one issue per task, labelled `feature` or `fix`, in a release milestone or in the backlog. Small fixes, refactors and docs go straight to a PR.                                                              |
| PR template                                                                                                   | **Simplified:** what, why, how it was tested, screenshots for UI.                                                                                                                                                            |
| Accessibility and i18n in the Definition of Done                                                              | **Applies** to new UI.                                                                                                                                                                                                       |
| Changesets (fixed mode, one version for the whole product)                                                    | **Applies.** Versions follow `0.y.z`: a breaking change bumps `y`, everything else bumps `z` (`minor` and `patch` changesets, see [Changesets](#changesets)).                                                                |
| SemVer stability guarantees, deprecation policy, OpenAPI breaking-change check                                | **Deferred** until 1.0. Breaking changes are allowed before 1.0 but must be named in the changeset.                                                                                                                          |
| Performance budgets, k6, size-limit                                                                           | **Deferred** until the hardening stage.                                                                                                                                                                                      |
| OpenTelemetry, error tracking, runbooks                                                                       | **Deferred** until the hardening stage. Structured logging applies now.                                                                                                                                                      |
| `SECURITY.md`, supported versions, Renovate, dependency licence check, vulnerability scan of dev dependencies | **Deferred** until the public announcement. Secret scanning, the vulnerability scan of runtime dependencies (`npm audit --omit=dev --audit-level=high`), permissive-only dependencies and blocked install scripts apply now. |
| End-to-end tests                                                                                              | **Applies** to critical paths once they exist in the UI.                                                                                                                                                                     |

## Principles

1. **`main` is always releasable.** Anything merged can ship today.
2. **Every change goes through a pull request.** No direct pushes to `main`, no exceptions for maintainers.
3. **Nothing merges red.** A failing check is fixed or the change is reverted. Checks are never skipped or disabled to get a merge through.
4. **Public interfaces are contracts.** The REST API, the SDKs, the rule format and the bucketing algorithm are what users depend on. Changing them is a deliberate, versioned, documented act.
5. **Unfinished work ships dark.** Incomplete features are merged behind a Flaglab flag rather than kept on long-lived branches.

## Workflow

### Issues first

- Every non-trivial change starts with an issue: a bug report or a feature proposal, using the templates in `.github/ISSUE_TEMPLATE`.
- A feature issue states the problem, the proposed behaviour, what is out of scope and how it will be verified.
- Decisions that are hard to reverse (data model, public API, dependencies with wide reach, security model) get an ADR before implementation. See [Documentation](#documentation).

### Branches and pull requests

- Trunk-based development: short-lived branches from `main`, merged within days, not weeks.
- Branch names: `<feature|fix>/<issue>-<short-description>`, e.g. `feature/42-rollout-schedule`.
- Keep pull requests small: aim for under 400 changed lines excluding generated files and lockfiles. Split larger work into a stack of PRs or ship it dark behind a flag.
- PRs are squash-merged; the PR title becomes the commit message.
- Every PR uses the template in `.github/pull_request_template.md`:
  - **What** changed and **why**, linking the issue (`Refs #42`).
  - **How it was tested**, including manual steps where relevant.
  - **Screenshots or a recording** for any UI change, in light and dark theme.
  - **Migration or upgrade notes** if users or operators must do anything.
- Open the PR as a draft early. Mark it ready only when it meets the Definition of Done.
- Review: at least one approval. A maintainer working alone does a self-review against the checklist after a break, reading the diff in the GitHub UI rather than the editor.

### Closing issues

- An issue can be delivered in one or more pull requests, each under ~400 changed lines. Every PR references the issue with `Refs #42`. The closing keywords (`Closes`, `Fixes`, `Resolves`) are not used, so merging a PR never closes an issue.
- After each merge, the acceptance criteria the PR completed are ticked in the issue.
- An issue is closed as a separate step once every criterion is ticked, with a comment listing the PRs, the criteria met, deviations from the plan and any follow-up issues.
- An issue is never closed with unticked criteria. An unnecessary or wrong criterion is first corrected in the issue; work that can wait moves to a new issue that links the original.
- Work found missing after an issue is closed goes into a new issue. A closed issue is reopened only if it was closed by mistake.
- An issue dropped without completion is closed as "not planned" with a comment explaining why.
- A milestone is closed after the release at the end of its phase.

### Commit messages

[Conventional Commits](https://www.conventionalcommits.org/) are required and enforced by commitlint in a `commit-msg` hook, which `npm install` sets up.

```
<type>[(<scope>)]: <summary in imperative mood, lower case, no period>
```

- Types: `feat`, `fix`, `perf`, `refactor`, `test`, `docs`, `build`, `ci`, `chore`, `revert`.
- Scopes, optional: `server`, `admin`, `sdk-js`, `rules`, `stats`, `ui`, `contracts`, `cli`, `simulator`, `demo`, `docs`, `ci`, `deps`.
- Breaking changes use `!` after the scope and a `BREAKING CHANGE:` footer explaining the migration.

## Definition of Done

A change is done when all of the following hold:

- [ ] It solves the issue as described, and nothing beyond it.
- [ ] Tests cover the new behaviour; a bug fix includes a test that failed before the fix.
- [ ] All CI checks pass.
- [ ] Public API changes are reflected in the OpenAPI spec, TSDoc and user docs.
- [ ] A changeset is added for any change to a package or app (`npx changeset`).
- [ ] UI changes are keyboard-operable, pass automated accessibility checks and work in both themes and at narrow widths.
- [ ] All user-facing strings go through i18n.
- [ ] Database changes include a migration and follow the migration rules.
- [ ] New configuration is validated at startup and documented in `.env.example`.
- [ ] No `TODO` without a linked issue (`// TODO(#123): ...`).

## Code standards

### TypeScript

- `strict: true` everywhere, plus `noUncheckedIndexedAccess` and `exactOptionalPropertyTypes`.
- No `any`. Use `unknown` and narrow it. The rare justified exception carries an inline comment explaining why.
- No non-null assertions (`!`) without a comment proving the value exists.
- Validate data at every trust boundary (HTTP input, environment, imported files) with the Zod schemas in `packages/contracts`. SDKs check only the envelope of the flag configuration, with `parseEnvelope()` from `@flaglab/contracts/envelope`, which has no dependencies and keeps SDK bundles small; the server validates the full configuration before publishing. Inside the boundary, trust the types.
- Prefer pure functions and explicit dependencies over hidden module state.

### Package boundaries

| Package          | May import from `@flaglab/*`        |
| ---------------- | ----------------------------------- |
| `rules`, `stats` | nothing                             |
| `contracts`      | `rules`, with `import type` only    |
| `sdk-js`         | `rules`, `contracts`                |
| `ui`             | nothing                             |
| `cli`            | `contracts`, `rules`                |
| `admin`          | `ui`, `contracts`, `rules`, `stats` |
| `server`         | `contracts`, `rules`, `stats`       |
| `demo-shop`      | `sdk-js`                            |
| `simulator`      | `contracts`, `sdk-js`               |

Any other `@flaglab/*` import is a lint error. `demo-shop` stands in for a customer's application, so it uses Flaglab only through the SDK.

`rules` and `stats` run identically on the server, in browsers and in React Native, so they import nothing outside their own package: no npm packages, no Node or browser APIs.

`ui` imports only React, `react-aria-components` and the `styled-system` an app generates with Panda, because an app bundles everything it imports; its Panda preset may also import `@pandacss/dev` and the Panda presets, which apps load at build time, and its stories and tests may also import Storybook, Vitest and Node built-ins.

`sdk-js` imports no npm package either, so applications that use it bundle only Flaglab code. The one exception is `react` in `src/react/**`, the entry point `@flaglab/sdk-js/react`, where `react` is an optional peer dependency: an application without React never loads it.

Inside a workspace, modules import each other with `./` paths or through the `#src/*` subpath import declared in its `package.json` (`import { match } from '#src/match.js'`). `../` imports in `src` are lint errors, because a relative path can reach another workspace's sources.

The rules are in `.oxlintrc.json`; `tests/boundaries.test.ts` checks them for every row of the table.

### Errors and logging

- Errors are typed and carry a stable machine-readable `code`. Never swallow an error; handle it or let it propagate.
- API errors follow RFC 9457 (Problem Details).
- Logs are structured JSON with a request ID. No personal data, secrets or flag evaluation contexts in logs.
- Comments explain _why_, not _what_.

### REST conventions

Every resource under `/api/v1` follows these rules, so clients handle all of them the same way:

- Paths are lowercase and matched case-sensitively: `/API/v1/projects` is not found.
- A list answers an object, `{ "items": [...] }`, never a bare array, so pagination can be added without breaking clients.
- A list that can grow without bound is paginated with a cursor: `limit` (50 by default, at most 200) and an opaque `cursor`; the response carries `nextCursor`, which is absent on the last page. An invalid cursor is `400 INVALID_CURSOR`.
- Request body schemas are strict: an unknown field is a `400`, so a typo or a field the server does not support yet is never silently ignored. Response schemas and the SDK configuration drop unknown fields, so a client built against an older version keeps working when fields are added.
- Field names are camelCase. Timestamps are ISO 8601 in UTC as `Date.toISOString()` writes them, for example `createdAt`.
- A resource with a natural key, such as a project, is addressed by that key in paths, and its internal UUID is not exposed.
- `201 Created` carries a `Location` header with the path of the new resource.
- Errors are Problem Details with a resource-specific code where a client can act on it, such as `PROJECT_NOT_FOUND` or `PROJECT_KEY_TAKEN`, next to the generic codes. New codes may appear, so clients handle a code they do not know.
- Request and response schemas live in `packages/contracts`; the server validates requests and describes responses with them.

### Formatting and linting

- oxlint and Prettier are the source of truth; formatting is never discussed in review.
- A `pre-commit` hook formats and lints the staged files.
- Lint warnings are treated as errors in CI.

## Testing

| Layer                  | Tool                            | What it covers                                                                                                                                       |
| ---------------------- | ------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| Unit                   | Vitest                          | `rules`, `stats`, SDK logic, pure functions. Property-based tests (fast-check) for rule evaluation and bucketing.                                    |
| Statistical validation | Vitest + `simulator`            | A/A tests keep the false-positive rate at α; A/B tests with a known effect detect it at the designed power; SRM detection triggers on skewed splits. |
| Integration            | Vitest + Testcontainers         | Server modules against real PostgreSQL and Redis. Authorization: every endpoint has a test that a user without the permission gets `403`.            |
| Component              | Storybook + Vitest browser mode | UI components and rule-graph nodes, with axe accessibility checks.                                                                                   |
| End-to-end             | Playwright                      | Critical paths only: create flag, edit rules, submit and approve a change, publish, run an experiment, import from code.                             |
| Load                   | k6                              | Flag config delivery and event ingestion, run nightly against a fixed baseline.                                                                      |

- Coverage thresholds: `rules` and `stats` at least 95% of lines and branches; the rest of the repo at least 80%. Coverage is a floor, not a goal.
- Unit tests are deterministic: no real network, no wall-clock time (inject a clock), seeded randomness. Integration tests use real services in containers over loopback and wait for them with bounded polling, never fixed sleeps.
- Flaky tests are quarantined within a day with an issue, then fixed or deleted.

## Compatibility and versioning

- The product follows [Semantic Versioning](https://semver.org/) with one version for all packages and apps (Changesets in fixed mode). Versions and changelogs are managed with Changesets.
- **REST API.** The OpenAPI spec in `packages/contracts` is the contract. CI fails on breaking changes to `/api/v1` unless the PR is labelled `breaking-change` and targets the next major version.
- **SDKs.** An SDK release works against the current and the previous minor version of the server.
- **Rule evaluation is frozen per version.** For the same rule set, context and salt, every SDK and the server return the same result. This is verified by a shared set of test fixtures that every SDK runs.
- **Bucketing never changes silently.** A change to hashing or bucketing would reassign users between variants, so it ships as a new, explicitly versioned algorithm. Existing flags keep the old one until they are migrated deliberately.
- **Deprecation.** A deprecated API or option keeps working for at least one minor release and emits a warning (a response header for the API, a console warning in SDKs). It is removed only in the next major version, with migration notes.

### Changesets

- Every PR that changes a package or app adds a changeset: run `npx changeset`, choose the packages and the bump, and write a summary for the changelog. The file in `.changeset/` is committed with the PR.
- No changeset is needed when a PR only changes tests, configuration or docs inside workspaces (`*.test.ts`, `*.test.tsx`, `__snapshots__/`, `*.config.ts`, `tsconfig*.json`, `*.md`) or anything outside `apps/*` and `packages/*`. The same list is in `changedFilePatterns` in `.changeset/config.json`, which the CI check uses.
- An empty changeset (`npx changeset --empty`) is for a PR that changes package files without changing what users get, such as an internal rename.
- Before 1.0, Changesets bumps literally (`major` on `0.y.z` gives `1.0.0`), so:
  - a breaking change is `minor`, and its summary starts with "Breaking:" and explains the migration;
  - everything else is `patch`;
  - `major` is not used, and `npm test` fails on a `major` changeset.
- All workspaces share one version. A new workspace starts at `0.0.0` and joins the shared version at the next release.
- `npm run changeset:version` applies the pending changesets, writes the changelogs and updates `package-lock.json`. It is run only when preparing a release.

## Database

- Migrations are generated with Drizzle, checked in, reviewed like code and are forward-only. A schema change comes with the migration that `npm run db:generate -w @flaglab/server` writes; CI fails when the two differ.
- Zero-downtime changes use expand and contract:
  1. Add the new column or table.
  2. Deploy code that writes to both and reads from the new one.
  3. Backfill.
  4. Remove the old column or table in a later release.
- No destructive change and its code switch in the same release.
- Published flag versions, the audit log and experiment events are append-only; nothing updates or deletes them in place.

## Security

- Report vulnerabilities privately as described in [SECURITY.md](SECURITY.md), never in public issues.
- No secrets in the repository. Secret scanning runs on every PR.
- Configuration is read only from the environment and validated at startup; the process refuses to start on invalid config.
- Authorization is enforced on the server for every endpoint. The admin UI hiding a control is never a security measure.
- Every mutation writes an audit log entry: who, what, when, and before and after values.
- API keys are scoped to a project and environment, hashed at rest and shown once on creation. Client-side keys are read-only.
- Dependencies are updated weekly by Renovate. CI runs dependency vulnerability and license checks. Runtime dependencies must use permissive licences (MIT, BSD, ISC, Apache-2.0, PSF-2.0, Python-2.0) so that any licence can be chosen for the project. Dev dependencies may also use MPL-2.0, BlueOak-1.0.0 and the Unlicense.
- Install scripts of dependencies are blocked by default: npm runs them only for packages approved in `allowScripts` in the root `package.json`. Record each decision with `npm install-scripts approve <pkg>` or `npm install-scripts deny <pkg>`. A PR that approves a script explains in its description why the package needs it.
- The admin UI ships with a strict Content Security Policy.

## Accessibility and internationalization

- The admin UI meets WCAG 2.2 AA. This includes the rule graph: every node is reachable and editable from the keyboard and has an accessible name.
- Colour is never the only way information is conveyed.
- Production is always visually distinct from other environments.
- English is the source language. Every user-facing string lives in the i18n catalogues; Russian is the second supported locale.
- `demo-shop` is exempt from i18n: it stands in for a customer's application and is English only. It still meets the accessibility rules above.

## Performance budgets

Each budget is enforced in CI. A PR that breaks a budget either fixes it or raises the budget in the same PR with a justification.

| Budget                            | Limit                                                       | Check       |
| --------------------------------- | ----------------------------------------------------------- | ----------- |
| Local flag evaluation in `sdk-js` | p99 under 1 ms for 100 rules                                | benchmark   |
| `sdk-js` bundle                   | under 10 KB min+gzip                                        | size-limit  |
| Admin initial JavaScript          | under 250 KB min+gzip                                       | size-limit  |
| Flag config endpoint              | p95 under 50 ms at the baseline load                        | k6, nightly |
| Event ingestion                   | accepts the baseline load without growing the queue backlog | k6, nightly |

## Observability

- The server emits OpenTelemetry traces and metrics for every request and background job.
- Errors are reported to the configured error tracker, with personal data scrubbed.
- The server exposes `/healthz` (liveness) and `/readyz` (readiness: database, Redis and queue reachable).
- Every alert has a runbook in `docs/runbooks`.

## Documentation

- Every package has a README: what it is, how to install it, a minimal example and links to the full docs.
- Public functions and types in published packages have TSDoc.
- User and operator docs live in `docs/`.
- Architecture Decision Records live in `docs/adr`, numbered and in [MADR](https://adr.github.io/madr/) format. An ADR is never edited after acceptance; a new ADR supersedes it.
- Diagrams are kept as code (Mermaid) next to the text they illustrate.

## Releases

- Changesets opens a release PR that collects pending changes. Merging it publishes the packages, tags the release and creates GitHub Releases with the changelog.
- npm packages are published with provenance.
- Docker images are published to GHCR with semver tags and an SBOM.
- Security fixes are released as patch versions of the latest minor, and of the previous minor while it is still supported.
- Supported versions are listed in [SECURITY.md](SECURITY.md).

## Continuous integration

A PR can merge only when all required checks pass:

- commit message lint
- format, lint and typecheck
- unit, statistical and integration tests with coverage thresholds
- component tests with accessibility checks
- end-to-end tests for critical paths
- build of every package and app
- bundle size limits
- OpenAPI breaking-change check
- changeset present for changes to packages and apps
- secret scan, dependency vulnerability scan and licence check

## Project management

- Work is tracked in GitHub Issues. Before 1.0, milestones are phases named by goal; from 1.0 they are release versions. Issues without a milestone form the backlog.
- Two labels: `feature` and `fix`. More labels may be introduced after 1.0.
- The public roadmap lives in `docs/ROADMAP.md`.

## Licence

The project licence has not been chosen yet. Until it is, external pull requests are not accepted; issues and discussions are welcome.
