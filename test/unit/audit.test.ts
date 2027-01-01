import { describe, expect, it } from "vitest";

import { auditGrantedAccess } from "../../src/contract/audit.js";
import { buildContract } from "../../src/contract/build.js";
import {
  GrantedAccessError,
  parseGrantedAccess,
} from "../../src/contract/granted-access.js";
import type { Observation } from "../../src/contract/observation.js";
import { githubPermissionCatalog } from "../../src/evidence/catalog.js";
import type { PermissionAssignment } from "../../src/permissions/types.js";
import { auditMatches, renderAudit } from "../../src/reporting/audit-output.js";

const COMMENT = "POST /repos/{owner}/{repo}/issues/{issue_number}/comments";
const READ_FILE = "GET /repos/{owner}/{repo}/contents/{path}";
const WRITE_FILE = "PUT /repos/{owner}/{repo}/contents/{path}";

describe("auditing granted access", () => {
  it("separates missing, excess, unused and needed permissions", () => {
    expect(
      verdicts([COMMENT, WRITE_FILE], {
        actions: "read",
        contents: "read",
        issues: "write",
      }),
    ).toEqual({
      actions: "unused",
      contents: "missing",
      issues: "needed",
    });
    expect(verdicts([READ_FILE], { contents: "write" })).toEqual({
      contents: "excess",
    });
  });

  it("accepts whichever alternative the App already holds", () => {
    expect(verdicts([COMMENT], { pull_requests: "write" })).toEqual({
      pull_requests: "needed",
    });
    expect(verdicts([COMMENT], { issues: "write" })).toEqual({
      issues: "needed",
    });
  });

  it("counts webhook subscriptions as a reason to hold a permission", () => {
    const permissions = { issues: "write", pull_requests: "write" } as const;
    const scenarios = [COMMENT, "POST /repos/{owner}/{repo}/pulls"];

    expect(verdicts(scenarios, permissions)).toMatchObject({ issues: "unused" });
    const audit = auditGrantedAccess(contractOf(scenarios), {
      permissions,
      events: ["issue_comment", "not_a_real_event"],
    });
    expect(audit.findings).toContainEqual(
      expect.objectContaining({
        permission: "issues",
        verdict: "excess",
        needed: "read",
        sources: ["event: issue_comment"],
      }),
    );
    expect(audit.unknownEvents).toEqual(["not_a_real_event"]);
  });

  it("lets single_file stand in for contents", () => {
    expect(verdicts([READ_FILE], { single_file: "read" })).toEqual({
      single_file: "needed",
    });
    expect(verdicts([WRITE_FILE], { single_file: "read" })).toMatchObject({
      contents: "missing",
    });
  });

  it("keeps the App's own choice when something else is missing", () => {
    expect(
      verdicts([READ_FILE], { single_file: "read" }, ["merge_group"]),
    ).toEqual({ merge_queues: "missing", single_file: "needed" });
  });

  it("respects a manual keep and repeats its reason", () => {
    const contract = contractOf([READ_FILE]);
    contract.manualKeeps = {
      checks: { level: "write", reason: "Used by the nightly job" },
    };
    const audit = auditGrantedAccess(contract, {
      permissions: { checks: "write", contents: "read" },
      events: [],
    });
    expect(auditMatches(audit)).toBe(true);
    expect(renderAudit(audit, contract)).toContain(
      "checks: write   kept: Used by the nightly job",
    );
  });

  it("names the source even when a route also needs metadata", () => {
    const route = "PUT /orgs/{org}/actions/secrets/{secret_name}/repositories/{repository_id}";
    const { findings } = auditGrantedAccess(contractOf([route]), {
      permissions: {},
      events: [],
    });
    expect(findings).toMatchObject([
      { permission: "organization_secrets", sources: [route] },
    ]);
  });

  it("says when an unused permission is needed by some requests", () => {
    const audit = auditGrantedAccess(contractOf([WRITE_FILE]), {
      permissions: { contents: "write", workflows: "write" },
      events: [],
    });
    expect(audit.findings).toContainEqual(
      expect.objectContaining({
        permission: "workflows",
        verdict: "unused",
        sometimes: [WRITE_FILE],
      }),
    );
  });
});

describe("reading granted access", () => {
  it("reads a Probot app.yml, comments and all", () => {
    expect(
      parseGrantedAccess(`
default_events:
  # - push
  - pull_request
  - issues
default_permissions:
  issues: write # triage
  metadata: read
  # checks: read
name: Triage
`),
    ).toEqual({
      permissions: { issues: "write", metadata: "read" },
      events: ["issues", "pull_request"],
    });
  });

  it("reads GitHub's installation JSON", () => {
    expect(
      parseGrantedAccess(
        JSON.stringify({
          id: 1,
          account: { login: "acme" },
          permissions: { contents: "read", organization_projects: "admin" },
          events: ["push"],
        }),
      ),
    ).toEqual({
      permissions: { contents: "read", organization_projects: "admin" },
      events: ["push"],
    });
  });

  it.each([
    ["no permission map", "name: Triage"],
    ["an unknown level", "default_permissions:\n  issues: everything"],
    ["a list", "- issues"],
    ["broken YAML", "default_permissions: {"],
    ["an alias", "a: &a { issues: read }\ndefault_permissions: *a"],
  ])("rejects %s without echoing it", (_kind, source) => {
    expect(() => parseGrantedAccess(source)).toThrow(GrantedAccessError);
  });
});

function verdicts(
  routes: string[],
  permissions: PermissionAssignment,
  events: string[] = [],
) {
  const { findings } = auditGrantedAccess(contractOf(routes), {
    permissions,
    events,
  });
  return Object.fromEntries(
    findings.map(({ permission, verdict }) => [permission, verdict]),
  );
}

function contractOf(routes: string[]) {
  return buildContract(
    routes.map((route): Observation => {
      const [method, routeTemplate = null] = route.split(" ");
      return {
        schemaVersion: 1,
        scenario: "audit",
        method: method as Observation["method"],
        routeTemplate,
        status: 200,
        requirements: null,
        evidenceSource: "none",
        finding: "missing_evidence",
      };
    }),
    githubPermissionCatalog,
  );
}
