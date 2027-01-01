import { createHash } from "node:crypto";

import { describe, expect, it } from "vitest";

import { buildContract } from "../../src/contract/build.js";
import type { Observation } from "../../src/contract/observation.js";
import {
  GITHUB_REST_CATALOG_ENTRIES,
  githubPermissionCatalog,
} from "../../src/evidence/catalog.js";

import {
  GITHUB_REST_ROWS,
  GITHUB_REST_SOURCE,
} from "../../src/evidence/github-rest.generated.js";
import {
  canonicalDNFKey,
  canonicalizeDNF,
} from "../../src/permissions/canonical.js";
import { parseAcceptedPermissionsHeader } from "../../src/permissions/header.js";
import { isSyntacticallySafeTemplate } from "../../src/routes/canonical.js";
import handReviewed from "../fixtures/catalog/hand-reviewed.json" with { type: "json" };

const metadataRoute = "/repos/{owner}/{repo}";
const commentRoute =
  "/repos/{owner}/{repo}/issues/{issue_number}/comments";

describe("public-beta GitHub REST catalog", () => {
  it("matches the checksum it was generated with", () => {
    const checksum = createHash("sha256").update(GITHUB_REST_ROWS).digest("hex");
    expect(githubPermissionCatalog.identity).toEqual({
      source: "github-docs",
      version: `2026-03-10.${GITHUB_REST_SOURCE.date.replaceAll("-", "")}`,
      checksum: `sha256:${checksum}`,
    });
  });

  it("holds well-formed, canonical rows", () => {
    expect(GITHUB_REST_CATALOG_ENTRIES.length).toBeGreaterThan(1_200);
    for (const entry of GITHUB_REST_CATALOG_ENTRIES) {
      const route = `${entry.method} ${entry.template}`;
      expect(isSyntacticallySafeTemplate(entry.template), route).toBe(true);
      expect(["app", "client", "installation", "public", "unsupported", "user"]).toContain(
        entry.token,
      );
      expect(entry.documentation).toMatch(
        /^https:\/\/docs\.github\.com\/en\/rest\/[a-z-]+\/[a-z-]+\?apiVersion=2026-03-10#\S+$/u,
      );
      if (entry.alternatives !== null) {
        expect(canonicalizeDNF(entry.alternatives), route).toEqual(
          entry.alternatives,
        );
      }
    }
  });

  // These 49 were reviewed by hand against docs.github.com before the catalog
  // was generated, so they check the generator independently.
  it.each(handReviewed)("agrees with the hand review of $route", (reviewed) => {
    const entry = GITHUB_REST_CATALOG_ENTRIES.find(
      ({ method, template }) => `${method} ${template}` === reviewed.route,
    );
    expect(entry?.alternatives).toEqual(
      parseAcceptedPermissionsHeader(reviewed.requirement),
    );
    expect(entry?.documentation).toBe(reviewed.documentation);
  });

  it("keeps AND and OR apart where a flat list would mislead", () => {
    const requirement = (method: string, template: string) => {
      const dnf = githubPermissionCatalog.lookup({ method, template });
      return dnf === null ? null : canonicalDNFKey(dnf);
    };
    expect(requirement("GET", "/repos/{owner}/{repo}/stargazers")).toBe(
      "contents=write;metadata=read",
    );
    expect(requirement("POST", "/repos/{owner}/{repo}/forks")).toBe(
      "administration=write,contents=read;contents=read,repository_creation=write",
    );
    expect(requirement("PUT", "/repos/{owner}/{repo}/contents/{path}")).toBe(
      "contents=write;contents=write,workflows=write",
    );
    expect(
      requirement("POST", "/app/installations/{installation_id}/access_tokens"),
    ).toBe("");
    expect(
      requirement("POST", "/repos/{owner}/{repo}/releases/{release_id}/assets"),
    ).toBeNull();
  });

  it("preserves the documented issue-or-pull-request alternatives", () => {
    expect(
      githubPermissionCatalog.lookup({
        method: "GET",
        template: commentRoute,
      }),
    ).toEqual([
      [{ permission: "issues", level: "read" }],
      [{ permission: "pull_requests", level: "read" }],
    ]);
    expect(
      githubPermissionCatalog.lookup({
        method: "POST",
        template: commentRoute,
      }),
    ).toEqual([
      [{ permission: "issues", level: "write" }],
      [{ permission: "pull_requests", level: "write" }],
    ]);
  });

  it("keeps mandatory metadata out of the selected contract", () => {
    const contract = buildContract(
      [
        observation({
          scenario: "repository-read",
          method: "GET",
          routeTemplate: metadataRoute,
          requirements: [[{ permission: "metadata", level: "read" }]],
        }),
      ],
      githubPermissionCatalog,
    );

    expect(contract.selectedPermissions).toEqual({});
    expect(contract.permissionFrontier).toEqual([{}]);
    expect(contract.routes[0]?.alternatives).toEqual([
      [{ permission: "metadata", level: "read" }],
    ]);
  });

  it("fails closed for excluded global and identity-shaped routes", () => {
    for (const route of [
      { method: "GET", template: "/repos/example/private-repository" },
      {
        method: "GET",
        template: "/repos/{owner}/{repo}/route-not-in-the-reviewed-catalog",
      },
    ]) {
      expect(githubPermissionCatalog.has(route), JSON.stringify(route)).toBe(
        false,
      );
      expect(githubPermissionCatalog.lookup(route)).toBeNull();
    }
  });
});

function observation(
  input: Pick<
    Observation,
    "scenario" | "method" | "routeTemplate" | "requirements"
  >,
): Observation {
  return {
    schemaVersion: 1,
    ...input,
    status: 200,
    evidenceSource: "runtime_header",
    finding: null,
  };
}
