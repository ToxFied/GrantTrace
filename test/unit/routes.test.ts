import { describe, expect, it } from "vitest";

import { githubPermissionCatalog } from "../../src/evidence/catalog.js";
import {
  isSyntacticallySafeTemplate,
  resolveSafeRoute,
} from "../../src/routes/canonical.js";

describe("safe route resolution", () => {
  it("accepts an exact pinned route template", () => {
    expect(
      resolveSafeRoute(
        "post",
        "/repos/{owner}/{repo}/issues/{issue_number}/comments",
        githubPermissionCatalog,
      ),
    ).toEqual({
      kind: "resolved",
      route: {
        method: "POST",
        template:
          "/repos/{owner}/{repo}/issues/{issue_number}/comments",
      },
    });
  });

  it.each([
    "/repos/acme/private/issues/1/comments",
    "/repos/{owner}/{repo}/issues/{number}/comments?token=secret",
    "https://ghe.example/api/repos/acme/private/issues/1/comments",
  ])("returns the catalog template for concrete or renamed input: %s", (url) => {
    const result = resolveSafeRoute(
      "POST",
      url,
      githubPermissionCatalog,
      "https://ghe.example/api",
    );
    expect(result).toEqual({
      kind: "resolved",
      route: {
        method: "POST",
        template: "/repos/{owner}/{repo}/issues/{issue_number}/comments",
      },
    });
  });

  it.each([
    "https://elsewhere.example/repos/acme/private/issues/1/comments",
    "/repos/acme/private",
    "/repos/{owner}/{repo}/unknown/{resource_id}",
  ])("rejects unknown routes and other hosts without keeping them: %s", (url) => {
    const result = resolveSafeRoute(
      "POST",
      url,
      githubPermissionCatalog,
      "https://api.github.com",
    );
    expect(result).toEqual({
      kind: "unresolved",
      method: "POST",
      reason: "unresolved_route",
    });
  });

  it("stores a parameterless path only when GitHub documents it", () => {
    expect(isSyntacticallySafeTemplate("/rate_limit")).toBe(true);
    expect(isSyntacticallySafeTemplate("/repos/acme/private")).toBe(false);
  });

  it("classifies GraphQL explicitly", () => {
    expect(resolveSafeRoute("POST", "/graphql", githubPermissionCatalog)).toEqual({
      kind: "unresolved",
      method: "POST",
      reason: "graphql",
    });
  });
});
