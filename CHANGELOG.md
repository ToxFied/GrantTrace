# Changelog

Notable user-facing changes to GrantTrace are documented here.

GrantTrace follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/)
and intends to use [Semantic Versioning](https://semver.org/) after the public
beta.

## [Unreleased]

## [0.1.0-beta.2] - 2027-01-01

### Added

- `audit` compares an App's granted permissions, from an `app.yml`, a manifest or
  GitHub's JSON, with the accepted contract. Webhook subscriptions count too.
- `explain` shows what a route, URL, Octokit method or webhook event needs,
  offline and without a project.
- The catalog covers all 1,307 routes in GitHub's REST reference and 78 webhook
  events. It is generated from `github/docs` at a recorded commit and replaces 49
  routes kept by hand.
- Recording sees axios, got, nock and everything else built on `node:http`, and
  Octokit when a test replaces or passes its own `fetch`, also in Jest and Vitest.
- `check --accept --allow-unknown` accepts requests whose permissions can't be
  known, such as GraphQL. They stay listed, and only a new one fails a check.
- `record --api-url` counts a test server that stands in for `api.github.com`.
  Without it, `record` names a host that Octokit called and that was skipped.
- `record --show-unknown` prints the path of a request that matches no route. It is
  never saved.
- A playground on the website, and recordings of ten open source projects in
  `case-studies/`.
- `scenario inspect <name>` shows one saved recording's permissions, routes and
  evidence without running it again.
- `frontier list` and `frontier select` choose between equally small permission
  sets.
- `check --format json` and `--format markdown`, and `--github-step-summary` for
  GitHub Actions.

### Changed

- Terminal output is much shorter. It shows each permission with the routes that
  need it and marks changes with `+`, `~` and `-`.
- Both API versions GitHub serves today, `2022-11-28` and `2026-03-10`, are
  accepted. The Octokit adapter no longer sets a version header.
- `admin` permissions are supported.
- Upgrading GrantTrace no longer fails `check` when routes, requirements and
  permissions are the same.
- A permission that only some requests need, such as `workflows: write`, is listed
  separately.
- Contracts use schema v3, where any minimal permission set can be selected.
  Older contracts are read and must be accepted once as v3.
- Live-proof reports state how much was proven (`proofStrength`, report schema
  v3) and never claim that `write` was needed where `read` might do.
- Every command that changes the contract is refused when CI is enabled.
- Node.js 22.15 or newer is required. Older versions missed Octokit calls through
  a replaced `fetch`, so `record` now refuses to run on them.
- The Markdown report and the job summary start with each permission change and
  the routes that need it. JSON has the same routes in `neededBy`.
- The All Contributors study is replaced by the recordings in `case-studies/`.

### Removed

- `ApiVersionMismatchError` from `granttrace/octokit`. An unknown API version is
  now reported in the recording.

### Fixed

- `commits/{ref}/check-runs`, `/status` and `/statuses` were recorded as
  `contents: read`. They need `checks: read` or `statuses: read`. Record again if
  your contract lists `GET /repos/{owner}/{repo}/commits/{ref}`.
- `@octokit/auth-app` tests were blocked by the token exchange that every App
  login makes.
- `HEAD` requests, encoded slashes, `/contents` without a path, and the
  `/repositories/{id}` URLs in pagination links resolve to their routes.
- A file or repository named `graphql` is no longer mistaken for a GraphQL query.
- GitHub's header and its documentation are compared by meaning, so a different
  order or a redundant alternative is no longer a contradiction.
- A request that nobody waited for is recorded even if the test runner kills the
  worker before GitHub or the mock answers.
- A command that crashes while starting is reported with its exit code, instead of
  as a command that made no GitHub request.
- `doctor` no longer fails on a fresh clone, where `record` creates what is missing.
- Scenario listing sorts by name and rejects recordings whose contents don't match
  their filename.

## [0.1.0-beta.1] - 2026-07-25

This is the first public beta release.

### Changed

- Automatic capture accepts runtime permission-header evidence only from
  requests to exactly `https://api.github.com`; off-origin responses are
  ignored.
- Live proof reports set `sourceCommit` only for a clean Git checkout. Dirty or
  unavailable Git state is represented as `null`.
- Public documentation now leads with the permission-review workflow, includes
  a complete consumer example, and documents the architecture and tradeoffs.

### Added

- A security reporting policy and GitHub contribution templates.
- Scenario-bound recording for supported GitHub REST calls through Node global
  `fetch` and the explicit Octokit adapter.
- Deterministic schema-v2 contracts with route-to-scenario attribution,
  per-scenario evidence provenance, full nondominated permission frontiers,
  and reasoned manual keeps.
- Human-reviewed contract acceptance and noninteractive CI checks.
- Optional restricted-token live proof with exact effective-permission
  accounting, built-in issue-comment negative controls, and cleanup reporting.
- A pinned 49-route GitHub REST permission catalog for API version
  `2026-03-10`.
- Strict local-state, credential-provider, package, portability, leakage, and
  deterministic-reproduction checks.

[Unreleased]: https://github.com/ToxFied/GrantTrace/commits/main
[0.1.0-beta.2]: https://github.com/ToxFied/GrantTrace/releases/tag/v0.1.0-beta.2
[0.1.0-beta.1]: https://github.com/ToxFied/GrantTrace/releases/tag/v0.1.0-beta.1
