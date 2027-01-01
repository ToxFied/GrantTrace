---
title: Permission catalog
description: Where GrantTrace's permission data comes from and how it is kept correct.
---

The catalog ships inside the package, so nothing is fetched at run time. It
holds **1,307** REST routes and **78** webhook events, and it is generated from
[`github/docs`](https://github.com/github/docs) at a pinned commit. That
repository has the structured data behind GitHub's own reference pages.

To ask it something, no setup is needed:

```bash
npx granttrace explain PUT /repos/acme/api/contents/README.md
npx granttrace explain checks.create
npx granttrace explain merge_group
```

## What an entry holds

| Field | Example |
| --- | --- |
| Route | `POST /repos/{owner}/{repo}/issues/{issue_number}/comments` |
| Permissions | `issues: write` or `pull_requests: write` |
| Credential | installation token, user token, the App's JWT, or its client secret |
| Octokit method | `issues.createComment` |
| Documentation | the matching section on docs.github.com |

The catalog's source, version and SHA-256 checksum are written into every
contract, so a contract always says which data it was checked against.

## Cases that need care

**Alternatives.** 70 routes accept one of several permissions. The catalog keeps
them as alternatives, because a flat list would ask for all of them.

**Permissions only some requests need.** Writing a file needs `contents: write`.
Writing one under `.github/workflows` also needs `workflows: write`. The route
alone doesn't show which it was, so GrantTrace asks for `contents: write` and
lists `workflows: write` under "Needed by some requests only". Six routes work
this way.

**No published permissions.** GitHub documents no permissions for 116 routes.
An App can't call 86 of them at all. A recorded request to one of these
is reported as unknown. GrantTrace never reads missing data as "needs nothing".

**No permission needed.** 129 routes work without any, such as `GET /rate_limit`,
or the ones an App calls with its own JWT or client secret.

## API versions

The data matches GitHub's reference for `2026-03-10`. The generator also
compares it with `2022-11-28`, and requests sent with either version, or with no
version header, are accepted. Any other version is reported as unknown.

## Updating it

```bash
pnpm catalog:generate                 # latest github/docs commit
pnpm catalog:generate --commit <sha>  # an exact one
```

The script rewrites `src/evidence/github-rest.generated.ts` and records the
commit it used. Review the diff like any other permission change. It stops on
prose or shapes it doesn't recognize, so new wording in GitHub's docs can't
slip through as a guess.

Before the catalog was generated, it was 49 routes reviewed by hand. Those
entries are still in the repository as a test fixture, and the generated data
must agree with every one of them.

`@octokit/app-permissions` is not used. It flattens alternatives, and its
published data is out of date.
