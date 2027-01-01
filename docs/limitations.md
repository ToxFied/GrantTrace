---
title: Limitations
description: What GrantTrace can't see, and what its results don't prove.
---

## Coverage

- A contract covers the GitHub REST requests your recorded scenarios made. Code
  that no scenario runs is missing from it, and so is anything that only happens
  in production.
- A permission missing from the contract is not automatically safe to remove
  from a live App. `audit` says the same under its results.
- Recording a scenario again replaces its earlier recording. Runs are not
  merged.

## What the recorder sees

It sees requests to `https://api.github.com` and to `https://uploads.github.com`
from Node.js processes. `record --api-url` adds one more address, for tests that
talk to a stand-in server:

| Client | Recorded |
| --- | --- |
| Global `fetch` and Octokit | yes |
| axios, got, node-fetch, `node:http` | yes |
| The same clients mocked with nock or msw | yes |
| Octokit with a replaced `fetch` | yes, including in Jest and Vitest, unless a bundler put Octokit in your own file |
| A replaced `fetch` that your code calls directly | no |
| A mocked Octokit object, such as `{ issues: { createComment: fn } }` | no, nothing is sent |
| `fetch` or `request` imported from the undici package | no |
| Other languages, `curl`, `git` | no |
| A child process or worker that drops `NODE_OPTIONS` | no |

For a client it misses, use the [explicit adapter](/docs/instrument-octokit).

A test suite that replaces some calls in a way GrantTrace can't see still passes
with the rest. Compare the request count that `record` prints with what you
expect.

## Requests it can't account for

These are kept as unknowns. They fail `check` with exit 7 until someone accepts
them with `check --accept --allow-unknown`:

- GraphQL queries, because GitHub publishes no permissions for them
- REST routes whose permissions GitHub doesn't document
- paths that match no documented route
- API versions other than `2022-11-28` and `2026-03-10`
- a response header that is malformed or disagrees with the documentation

GitHub Enterprise Server has no support at all. Requests to it are ignored.

## Permission data

- The data is as correct as GitHub's documentation. When tests use mocked
  responses, no live response confirms it.
- Some requests need an extra permission that depends on their content, such as
  `workflows: write` for files under `.github/workflows`. GrantTrace never looks
  at content, so it lists the permission separately and doesn't select it.
- `single_file` counts as `contents` access in an audit. Recordings have no
  paths, so GrantTrace can't tell whether it was the registered file.
- Issues and pull requests share some routes, such as the one that posts a
  comment. GitHub's docs accept either permission there without saying whether the
  choice depends on which of the two it is. If your App comments on pull requests,
  prefer the set with `pull_requests: write`.
- The selected set is one choice among equally small ones. Nothing says it is the
  best for you. See [`frontier`](/docs/cli-reference#frontier).

## Contracts

- A route is attributed to scenarios. Commands, test files and source lines are
  not stored.
- Contracts with schema v1 or v2 can be read, but must be reviewed and accepted
  as v3 before they can be changed or proven.
- Manual keeps apply to the whole contract, so every live proof requests them.
  They record a decision and are never evidence.

## Live proof

- It runs one scenario at a time, on macOS and Linux. Windows is refused because
  GrantTrace can't confirm there that every child process has ended.
- Negative controls exist for reading and creating issue comments only. Other
  permissions are reported as reproduced, which is a weaker claim.
- A control removes a whole permission. It can't show that `write` was needed
  where `read` might do.
- Mutating controls make real requests to the test repository. If cleanup fails,
  the proof fails.
- The test process receives a short-lived installation token and could print it.
  The App's private key never reaches it.
- `sourceCommit` is filled in only for a clean checkout, and it isn't a
  signature.

[Live proof](/docs/live-proof) explains the results in full.

## Privacy and platforms

- GrantTrace doesn't store the output of your test command, but it can't stop the
  command from printing a secret.
- `.granttrace/` is ignored by Git. It isn't encrypted.
- On Windows, `record` runs the command but reports a cleanup failure, for the
  reason above. `check`, `audit`, `explain` and `analyze` work there.
- macOS Keychain support calls `/usr/bin/security`. Other systems use an
  environment secret or a private-key file with mode `0600` inside a directory
  with mode `0700`.
