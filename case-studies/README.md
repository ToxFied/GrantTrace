# Real projects

`results.json` holds what GrantTrace recorded from the test suites of ten
open source projects. `projects.json` has the pinned commit, install command and
test command for each.

```bash
pnpm build
pnpm case-study                          # compare with the saved results
pnpm case-study --only wip/app           # one project
pnpm case-study --update                 # save new results
```

The script fetches each commit, installs its dependencies with lifecycle scripts
off, runs the tests under `granttrace record`, and deletes the checkout. It
changes nothing in the projects and runs two at a time. Expect a few minutes and
several GB of temporary disk space.

It does run other people's code. No credentials are passed on, but that is not a
sandbox, so use a container if you want one.

## What the results mean

- The tests mock GitHub, so the permission data comes from GitHub's
  documentation and no live response confirmed it.
- The permissions cover what each suite runs. A project can need more in
  production.
- `unaccounted` lists requests whose permissions nobody can look up, such as
  GraphQL queries.
- `audit` compares the contract with the `app.yml` at that commit. The live
  App's settings can differ from that file.

`semantic-release/github` tests against `https://api.github.local`, so it is
recorded with `--api-url`. `repository-settings/app` uses random test data, so its
request count changes from run to run while the contract stays the same. Only its
integration tests are recorded, because its unit tests call the live API.

`github/safe-settings` has unit tests that mock Octokit as a plain object, so nothing
is sent. Its integration tests are recorded instead. One of them requests a made-up
path on purpose.

Only Renovate's tests for GitHub are recorded. Some of them call made-up paths such
as `/some-url`, which is why it has unknown routes. It needs `administration: write`
and `emails: read` for working through forks and for reading the address of a user
token, and its own documentation doesn't ask for either in an App.

One spec is left out. `electron/trop` has a sandbox server test that binds
`127.0.0.2`, which macOS doesn't set up by default.
