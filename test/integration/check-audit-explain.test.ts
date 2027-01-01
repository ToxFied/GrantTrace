import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { runCli } from "../../src/cli/main.js";
import { writeObservations } from "../../src/contract/observation-file.js";
import type { Observation } from "../../src/contract/observation.js";
import { GITHUB_EVENT_REQUIREMENTS } from "../../src/evidence/entries.js";

const listIssues: Observation = {
  schemaVersion: 1,
  scenario: "triage",
  method: "GET",
  routeTemplate: "/repos/{owner}/{repo}/issues",
  status: 200,
  requirements: null,
  evidenceSource: "none",
  finding: "missing_evidence",
};
const graphql: Observation = {
  ...listIssues,
  method: "POST",
  routeTemplate: null,
  finding: "graphql",
};

let directory: string;
beforeEach(async () => {
  directory = await mkdtemp(join(tmpdir(), "granttrace-commands-"));
  await run("init");
});
afterEach(() => rm(directory, { recursive: true, force: true }));

describe("requests GrantTrace cannot account for", () => {
  it("shows what is known, blocks, and needs explicit acceptance", async () => {
    await record([listIssues, graphql]);

    const blocked = await run("check", "--accept");
    expect(blocked.code).toBe(7);
    expect(blocked.stderr).toContain("+ issues: read");
    expect(blocked.stderr).toContain(
      "triage  POST /graphql  GitHub publishes no permissions for GraphQL queries",
    );
    expect(blocked.stderr).toContain("granttrace check --accept --allow-unknown");

    expect((await run("check", "--accept", "--allow-unknown")).code).toBe(0);
    expect(
      JSON.parse(await readFile(join(directory, "granttrace.lock.json"), "utf8")),
    ).toMatchObject({ unknowns: [{ finding: "graphql", scenario: "triage" }] });

    const passed = await run("check");
    expect(passed.code).toBe(0);
    expect(passed.stdout).toContain("Accepted blind spots");
  });

  it("blocks again when a new one appears", async () => {
    await record([listIssues, graphql]);
    await run("check", "--accept", "--allow-unknown");
    await record([
      listIssues,
      graphql,
      { ...graphql, method: "GET", finding: "unresolved_route" },
    ]);

    const result = await run("check");
    expect(result.code).toBe(7);
    expect(result.stderr).toContain("GET (unknown route)");
    expect(result.stderr).not.toContain("GraphQL");
  });

  it("only allows them while accepting", async () => {
    expect((await run("check", "--allow-unknown")).code).toBe(2);
  });
});

describe("granttrace audit", () => {
  it("exits 6 with the change to make, then 0 once it is made", async () => {
    await record([listIssues]);
    await run("check", "--accept");
    await writeFile(
      join(directory, "app.yml"),
      "default_permissions:\n  issues: write\n  checks: read\n",
    );

    const excess = await run("audit", "app.yml");
    expect(excess.code).toBe(6);
    expect(excess.stdout).toContain("~ issues: write -> read");
    expect(excess.stdout).toContain("- checks: read");

    await writeFile(
      join(directory, "app.yml"),
      "default_permissions:\n  issues: read\n",
    );
    const json = await run("audit", "app.yml", "--format", "json");
    expect(json.code).toBe(0);
    expect(JSON.parse(json.stdout)).toMatchObject({
      needed: { issues: "read" },
      findings: [{ permission: "issues", verdict: "needed" }],
    });
  });

  it("explains a missing contract and an unreadable file", async () => {
    await writeFile(join(directory, "app.yml"), "default_permissions: {}\n");
    expect((await run("audit", "app.yml")).stderr).toContain(
      "no valid granttrace.lock.json",
    );
    expect((await run("audit", "missing.yml")).code).toBe(5);
    expect((await run("audit")).code).toBe(2);
  });
});

describe("granttrace explain", () => {
  it.each([
    [["GET", "/repos/a/b/commits/main/check-runs"], "Needs    checks: read"],
    [["https://api.github.com/repos/a/b/pulls?state=open"], "GET /repos/{owner}/{repo}/pulls\n"],
    [["issues.createComment"], "issues: write or pull_requests: write"],
    [["addLabels"], "POST /repos/{owner}/{repo}/issues/{issue_number}/labels"],
    [["octokit.rest.issues.createComment"], "POST /repos/{owner}/{repo}/issues/{issue_number}/comments"],
    [["POST", "/repos/{owner}/{repo}/git/refs"], "contents: write, and for some requests workflows: write"],
    [["PUT /repos/a/b/contents/docs/a.md"], "PUT /repos/{owner}/{repo}/contents/{path}"],
    [["/app"], "the App's own JWT"],
    [["issue_comment"], "Needs  issues: read"],
    [["apps.checkToken"], "client ID and secret"],
    [["GET", "/app/installation-requests"], "the App's own JWT"],
    [["apps.createFromManifest"], "none needed"],
  ])("answers %j", async (args, expected) => {
    const result = await run("explain", ...args);
    expect(result.code).toBe(0);
    expect(result.stdout).toContain(expected);
  });

  it("fails on a route GitHub does not document", async () => {
    expect((await run("explain", "/private/thing")).code).toBe(2);
    expect((await run("explain", "FETCH", "/user")).code).toBe(2);
  });
});

describe("webhook event requirements", () => {
  it("name only permissions in the form the contract schema accepts", () => {
    expect(GITHUB_EVENT_REQUIREMENTS.size).toBeGreaterThan(70);
    expect(GITHUB_EVENT_REQUIREMENTS.get("milestone")).toEqual([
      [{ permission: "issues", level: "read" }],
      [{ permission: "pull_requests", level: "read" }],
    ]);
    for (const alternatives of GITHUB_EVENT_REQUIREMENTS.values()) {
      for (const { permission, level } of alternatives.flat()) {
        expect(permission).toMatch(/^[a-z][a-z_]+$/u);
        expect(level).toBe("read");
      }
    }
  });
});

async function record(observations: Observation[]) {
  await writeObservations(
    join(directory, ".granttrace", "observations", "triage.ndjson"),
    observations,
  );
}

async function run(...args: string[]) {
  let stdout = "";
  let stderr = "";
  const code = await runCli(args, {
    cwd: directory,
    environment: {},
    stdout: { write: (value) => Boolean((stdout += String(value))) },
    stderr: { write: (value) => Boolean((stderr += String(value))) },
  });
  return { code, stdout, stderr };
}
