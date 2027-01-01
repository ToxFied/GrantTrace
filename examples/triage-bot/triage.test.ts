import assert from "node:assert/strict";
import test from "node:test";

import { Octokit } from "@octokit/core";

import { triage } from "./src/triage.js";

const config = JSON.stringify({ crash: "bug", support: "enhancement" });

// An ordinary test double. Nothing here knows about GrantTrace.
const octokit = new Octokit({
  request: {
    fetch: async (url: string) =>
      Response.json(
        url.includes("/contents/")
          ? { type: "file", content: Buffer.from(config).toString("base64") }
          : {},
      ),
  },
});
const issue = { owner: "acme", repo: "api", number: 42 };

test("labels an issue by a word in its title", async () => {
  assert.equal(await triage(octokit, { ...issue, title: "Crash on start" }), "bug");
});

test("falls back to needs-triage", async () => {
  assert.equal(await triage(octokit, { ...issue, title: "Hello" }), "needs-triage");
});
