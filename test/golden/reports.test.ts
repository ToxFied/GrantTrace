import { readFile } from "node:fs/promises";

import { describe, expect, it } from "vitest";

import { buildContract } from "../../src/contract/build.js";
import { diffContracts } from "../../src/contract/diff.js";
import type { Observation } from "../../src/contract/observation.js";
import { loadObservations } from "../../src/contract/observation-file.js";
import { serializeContract } from "../../src/contract/serialize.js";
import { githubPermissionCatalog } from "../../src/evidence/catalog.js";
import {
  renderAnalysisReport,
  renderContractDiff,
} from "../../src/reporting/terminal.js";

const fixture = new URL(
  "../fixtures/observations/triage.ndjson",
  import.meta.url,
);

describe("golden output", () => {
  it("keeps contract and plain terminal output stable", async () => {
    const observations = await loadObservations(fixture.pathname);
    const contract = buildContract(observations, githubPermissionCatalog);
    const emptyPrevious = {
      ...contract,
      scenarios: [],
      routes: [],
      selectedPermissions: {},
      permissionFrontier: [{}],
    };

    await expectGolden(
      "triage-contract.json",
      serializeContract(contract),
    );
    await expectGolden(
      "triage-analysis.txt",
      renderAnalysisReport(contract, observations.length),
    );
    await expectGolden(
      "new-permission-diff.txt",
      renderContractDiff(diffContracts(emptyPrevious, contract), contract),
    );
  });

  it("blames a level change on the routes that need the new level", () => {
    const observe = (method: "GET" | "PUT"): Observation => ({
      schemaVersion: 1,
      scenario: "docs",
      method,
      routeTemplate: "/repos/{owner}/{repo}/contents/{path}",
      status: 200,
      requirements: null,
      evidenceSource: "pinned_catalog",
      finding: null,
    });
    const before = buildContract([observe("GET")], githubPermissionCatalog);
    const after = buildContract(
      [observe("GET"), observe("PUT")],
      githubPermissionCatalog,
    );
    expect(renderContractDiff(diffContracts(before, after), after)).toContain(
      [
        "  ~ contents: read -> write",
        "      PUT /repos/{owner}/{repo}/contents/{path}",
        "",
      ].join("\n"),
    );
  });
});

async function expectGolden(name: string, actual: string): Promise<void> {
  const expected = await readFile(new URL(name, import.meta.url), "utf8");
  expect(actual).toBe(expected);
}
