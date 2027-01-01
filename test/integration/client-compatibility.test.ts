import { mkdtemp, rm } from "node:fs/promises";
import { spawn } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { loadObservations } from "../../src/contract/observation-file.js";
import { createRecorderConfig } from "../../src/octokit/config.js";
import { instrumentOctokitRequest } from "../../src/runtime/octokit-hook.js";
import { injectRuntimePreload } from "../../src/runtime/injection.js";

const fixture = fileURLToPath(
  new URL("../fixtures/clients/list-issues.mjs", import.meta.url),
);
const listIssues = {
  method: "GET",
  routeTemplate: "/repos/{owner}/{repo}/issues",
  status: 200,
  evidenceSource: "runtime_header",
  requirements: [[{ permission: "issues", level: "read" }]],
  finding: null,
};
const createIssue = {
  method: "POST",
  routeTemplate: "/repos/{owner}/{repo}/issues",
  status: 201,
};
const exchangeToken = {
  method: "POST",
  routeTemplate: "/app/installations/{installation_id}/access_tokens",
  status: 201,
};

describe("clients recorded by the preload, without app changes", () => {
  let directory: string;

  beforeAll(async () => {
    directory = await mkdtemp(join(tmpdir(), "granttrace-client-"));
  });
  afterAll(() => rm(directory, { recursive: true, force: true }));

  it.concurrent.each([
    ["global fetch", [listIssues]],
    ["Octokit with nock", [listIssues]],
    ["Octokit after globalThis.fetch is replaced", [listIssues]],
    ["Octokit with a request.fetch option", [listIssues]],
    ["Octokit compiled by vm.compileFunction", [listIssues]],
    ["Octokit compiled by vm.Script", [listIssues]],
    ["Octokit as a GitHub App installation", [exchangeToken, listIssues]],
    ["axios", [listIssues]],
    ["a request answered before it ends", [createIssue]],
    ["a request that fails after its response", [listIssues]],
    ["node:https", [listIssues]],
  ])("records %s exactly once", async (client, expected) => {
    expect(await record(client)).toMatchObject(expected);
  });

  async function record(client: string) {
    const session = await mkdtemp(join(directory, "session-"));
    const config = createRecorderConfig("clients", session);
    const child = spawn(process.execPath, [fixture, client], {
      env: injectRuntimePreload({
        ...process.env,
        GRANTTRACE_RECORDING: "1",
        GRANTTRACE_SCENARIO: config.scenario,
        GRANTTRACE_SESSION_DIR: session,
      }),
      stdio: ["ignore", "ignore", "pipe"],
    });
    let stderr = "";
    child.stderr.on("data", (chunk) => {
      stderr += String(chunk);
    });
    const code = await new Promise((resolve) => child.once("close", resolve));
    expect(code, stderr).toBe(0);
    return loadObservations(config.observationsFile);
  }
});

describe("the Octokit source hook", () => {
  const wrapper = '(process[Symbol.for("granttrace.recordFetch")]?.(fetch) ?? fetch)';

  it.each([
    ["v8 and later", "await fetch(requestOptions.url, {"],
    ["v6", "return fetch(\n    requestOptions.url,\n"],
  ])("wraps the one network call in %s", (_version, source) => {
    expect(instrumentOctokitRequest(source)).toBe(
      source.replace("fetch", wrapper),
    );
  });

  it("leaves every other source alone", () => {
    const source = "const fetch = options.fetch; fetch(url, init);";
    expect(instrumentOctokitRequest(source)).toBe(source);
  });
});
