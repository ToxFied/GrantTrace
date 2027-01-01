# Triage bot

A small GitHub App that labels new issues, with ordinary tests and an `app.yml`
that asks for too much.

- [`src/triage.ts`](src/triage.ts) reads a config file, adds a label and posts a
  comment.
- [`triage.test.ts`](triage.test.ts) tests it with a fake `fetch`. It has no
  GrantTrace code and needs no GitHub account.
- [`app.yml`](app.yml) lists the permissions the App asks for.
- [`granttrace.lock.json`](granttrace.lock.json) is the accepted contract.

## Run it

From the repository root, build GrantTrace once and go to the example:

```bash
pnpm install
pnpm build
cd examples/triage-bot
```

Record the tests and compare them with the contract:

```bash
node ../../dist/cli/bin.js record triage -- node --import tsx --test triage.test.ts
```

This ends with `GrantTrace check passed`. Now compare the contract with what the
App asks for:

```bash
node ../../dist/cli/bin.js audit app.yml
```

```text
GrantTrace audit: changes required

Granted permissions
  ~ contents: write -> read  more than needed
      GET /repos/{owner}/{repo}/contents/{path}
  - pull_requests: write     nothing recorded needs it
    issues: write
      POST /repos/{owner}/{repo}/issues/{issue_number}/comments
      POST /repos/{owner}/{repo}/issues/{issue_number}/labels

Based on 1 recorded scenario and the events this App subscribes to.
Code that no scenario runs can need more.
```

## Make it need more

Add this to the end of `triage` in `src/triage.ts`, before the `return`:

```ts
await octokit.request("PATCH /repos/{owner}/{repo}/issues/{issue_number}", {
  owner,
  repo,
  issue_number,
  assignees: [owner],
});
await octokit.request("POST /repos/{owner}/{repo}/git/refs", {
  owner,
  repo,
  ref: `refs/heads/issue-${issue_number}`,
  sha: "0".repeat(40),
});
```

Record again. The new branch turns `contents: read` into `contents: write`, so
the check exits 6 and names `POST /repos/{owner}/{repo}/git/refs`. The new
assignee needs nothing more, because the App already writes to issues.
