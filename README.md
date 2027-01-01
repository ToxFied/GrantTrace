# GrantTrace

Find out which permissions your GitHub App really uses, from the tests you
already have.

[Try it in the browser](https://toxfied.github.io/GrantTrace/) ·
[Docs](https://toxfied.github.io/GrantTrace/docs/) ·
[How it was built](https://toxfied.github.io/GrantTrace/docs/case-study/) ·
[npm](https://www.npmjs.com/package/granttrace)

[![npm version](https://img.shields.io/npm/v/granttrace?label=npm)](https://www.npmjs.com/package/granttrace)
[![CI](https://github.com/ToxFied/GrantTrace/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/ToxFied/GrantTrace/actions/workflows/ci.yml)
[![Security](https://github.com/ToxFied/GrantTrace/actions/workflows/security.yml/badge.svg?branch=main)](https://github.com/ToxFied/GrantTrace/actions/workflows/security.yml)

<img src="https://raw.githubusercontent.com/ToxFied/GrantTrace/main/website/public/cli/02-check.png" width="690" alt="granttrace check reports that contents went from read to write because of PUT /repos/{owner}/{repo}/contents/{path}">

GitHub's settings page lists what an App may do. It doesn't say which of those
permissions the code uses, or which pull request made a new one necessary, so
broad grants tend to stay forever.

GrantTrace runs your test command and watches the requests it sends to GitHub.
It looks up what each one needs in GitHub's own REST reference, works out the
smallest set of permissions that covers them all, and saves it with the reasons
in `granttrace.lock.json`. When a pull request needs more access, CI fails and
names the route responsible.

## Results on real projects

These are the projects' own test suites at pinned commits, recorded without
changing their code. For Renovate it is only the part that talks to GitHub, and
for safe-settings the integration tests.

| Project | Requests | Routes | Permissions used | Not accounted for |
| --- | ---: | ---: | --- | --- |
| [all-contributors/app](https://github.com/all-contributors/app) | 151 | 9 | contents: write, pull_requests: write | none |
| [electron/clerk](https://github.com/electron/clerk) | 166 | 6 | pull_requests: write, statuses: write | none |
| [electron/trop](https://github.com/electron/trop) | 283 | 9 | checks: write, contents: read, issues: write | none |
| [github/safe-settings](https://github.com/github/safe-settings) | 472 | 44 | actions: read, actions_variables: write, administration: write, checks: write, contents: write, environments: write, members: read, organization_custom_org_roles: read, pull_requests: write | undocumented paths |
| [googleapis/release-please](https://github.com/googleapis/release-please) | 90 | 13 | contents: write, pull_requests: write | GraphQL |
| [release-drafter/release-drafter](https://github.com/release-drafter/release-drafter) | 218 | 20 | contents: write, issues: read, pull_requests: write | GraphQL, release asset upload |
| [renovatebot/renovate](https://github.com/renovatebot/renovate) | 1,124 | 38 | administration: write, checks: read, contents: write, emails: read, issues: write, pull_requests: write, statuses: write, vulnerability_alerts: read | GraphQL, undocumented paths |
| [repository-settings/app](https://github.com/repository-settings/app) | 175 | 35 | actions: read, administration: write, contents: read, issues: write, members: read | none |
| [semantic-release/github](https://github.com/semantic-release/github) | 393 | 11 | contents: write, issues: write, pull_requests: read | GraphQL |
| [wip/app](https://github.com/wip/app) | 262 | 8 | checks: write, contents: read, pull_requests: read | none |

Comparing four of them with the permissions their repository asks for found
something in each:

- **all-contributors** grants `issues: write`. Its suite never needs more than
  `issues: read`, and only because the App subscribes to `issue_comment`.
- **WIP** subscribes to `merge_group` but doesn't list `merge_queues: read`,
  which GitHub's docs require for that event.
- **safe-settings**, GitHub's own App, asks for 17 permissions besides
  `metadata: read`. Its integration tests and webhooks account for 10 of them, and
  for three of those at a lower level than granted. The other seven may be used by
  code those tests don't reach, so that is where a review should start.
- **Renovate** documents `checks: write` for self-hosted Apps. Its tests only read
  check runs, and nothing in the source at that commit writes one.

[`case-studies/`](https://github.com/ToxFied/GrantTrace/tree/main/case-studies)
has the commits, the commands and a script that repeats all of it.

## Quick start

You need Node.js 22.15 or newer and a test or script that calls GitHub. Mocked
responses are fine.

```bash
npm install --save-dev granttrace@beta

npx granttrace record triage -- npm test    # run, review, accept
npx granttrace audit app.yml                # compare with what the App is granted
```

`record` shows what it found and asks before it writes
`granttrace.lock.json`. Commit that file. In CI, record again and compare:

```bash
npx granttrace record triage --no-review -- npm test
npx granttrace check
```

If your tests talk to a local server instead of `api.github.com`, add
`--api-url http://localhost:3000` to `record`.

`check` exits 6 when the contract changed. It never accepts anything in CI.

`explain` answers a single question without any setup:

```console
$ npx granttrace explain issues.createComment
POST /repos/{owner}/{repo}/issues/{issue_number}/comments

  Needs    issues: write or pull_requests: write
  Token    installation token
  Octokit  octokit.rest.issues.createComment
```

The npm beta is older than this README. Until the next release, `audit` and
`explain` need a [checkout of this repository](#development).

## How it works

1. **Record.** A preload in the test process sees requests made with `fetch`,
   Octokit, axios, got and anything else built on `node:http`. It
   sits above nock and msw, so mocked requests count too, and it never changes a
   request or a response.
2. **Match.** Each URL becomes a route template such as
   `GET /repos/{owner}/{repo}/pulls`. The concrete URL is dropped in memory, so
   no owner, repository, ID or token is ever written down.
3. **Look up.** The catalog covers all 1,307 routes in GitHub's REST reference
   and 78 webhook events, generated from
   [`github/docs`](https://github.com/github/docs) at a pinned commit. If GitHub
   sends its `X-Accepted-GitHub-Permissions` header, both sources have to agree.
4. **Solve.** Some routes accept one of several permissions. GrantTrace keeps
   every minimal combination and picks the one with the fewest writes. You can
   [choose another](https://toxfied.github.io/GrantTrace/docs/cli-reference/#frontier).
5. **Compare.** The lockfile has no timestamps or machine details, so the same
   tests always produce the same bytes and a diff always means something.

Property tests compare the solver with a brute-force search and the router with a
naive matcher, then run the solver on random sets of GitHub's real routes. The
[case study](https://toxfied.github.io/GrantTrace/docs/case-study/) covers the
decisions and the bugs that changed them.

There is also an optional
[live proof](https://toxfied.github.io/GrantTrace/docs/live-proof/). It reruns a
scenario against a throwaway repository with a token that has only the recorded
permissions.

## What it can't tell you

- Code that no test runs. A permission missing from the contract may still be
  needed in production.
- GraphQL. GitHub publishes no permission data for it, so GrantTrace reports
  the request as unknown and fails until someone accepts it.
- GitHub Enterprise Server, `GITHUB_TOKEN` in Actions, and personal access
  tokens.
- A `fetch` your test replaced by hand, unless Octokit is what calls it. Mocks
  made with nock or msw always work.

[Limitations](https://toxfied.github.io/GrantTrace/docs/limitations/) has the
full list.

## Development

```bash
corepack enable
pnpm install --frozen-lockfile
pnpm verify                                 # types, lint, tests, build
pnpm granttrace explain issues.createComment
```

[CONTRIBUTING.md](https://github.com/ToxFied/GrantTrace/blob/main/CONTRIBUTING.md)
has the rules for changes. Report vulnerabilities through
[SECURITY.md](https://github.com/ToxFied/GrantTrace/blob/main/SECURITY.md).

[MIT](https://github.com/ToxFied/GrantTrace/blob/main/LICENSE)
