import { describe, expect, it } from "vitest";

import {
  GITHUB_REST_CATALOG_ENTRIES,
  type CatalogEntry,
} from "../../src/evidence/catalog.js";
import { parseApiUrl } from "../../src/runtime/api-url.js";
import { resolveRuntimeRoute } from "../../src/runtime/route.js";

describe("runtime GitHub REST route resolution", () => {
  it("maps a concrete GitHub URL to its canonical pinned template", () => {
    expect(
      resolveRuntimeRoute(
        "post",
        "https://api.github.com/repos/secret-owner/secret-repo/issues/42/comments?token=secret",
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

  it("supports multi-segment repository content paths", () => {
    expect(
      resolveRuntimeRoute(
        "GET",
        new URL(
          "https://api.github.com/repos/secret-owner/secret-repo/contents/src/nested/private.ts",
        ),
      ),
    ).toEqual({
      kind: "resolved",
      route: {
        method: "GET",
        template: "/repos/{owner}/{repo}/contents/{path}",
      },
    });
  });

  it.each([
    ["GET", "commits/main/check-runs", "commits/{ref}/check-runs"],
    ["GET", "commits/main/status", "commits/{ref}/status"],
    ["GET", "commits/heads/main/status", "commits/{ref}/status"],
    ["GET", "commits/heads%2Fmain/statuses", "commits/{ref}/statuses"],
    ["GET", "commits/abc123/pulls", "commits/{commit_sha}/pulls"],
    ["GET", "commits/feature/x", "commits/{ref}"],
    ["GET", "git/ref/heads/feature/x", "git/ref/{ref}"],
    ["GET", "git/ref/heads%2Ffeature%2Fx", "git/ref/{ref}"],
    ["GET", "branches/release/1.x/protection", "branches/{branch}/protection"],
    ["GET", "compare/main...feature/x", "compare/{basehead}"],
    ["DELETE", "issues/1/labels/area%2Fdocs", "issues/{issue_number}/labels/{name}"],
    ["DELETE", "issues/1/labels/100%25", "issues/{issue_number}/labels/{name}"],
    ["GET", "releases/tags/v1%2F2", "releases/tags/{tag}"],
    ["PUT", "contents/.github/workflows/ci.yml", "contents/{path}"],
    ["GET", "contents/src/graphql", "contents/{path}"],
    ["GET", "contents", "contents/{path}"],
    ["GET", "contents/", "contents/{path}"],
  ])("resolves %s %s", (method, path, template) => {
    expect(
      resolveRuntimeRoute(method, `https://api.github.com/repos/o/r/${path}`),
    ).toEqual({
      kind: "resolved",
      route: { method, template: `/repos/{owner}/{repo}/${template}` },
    });
  });

  it.each([
    ["repositories/1300192/issues?page=2", "/repos/{owner}/{repo}/issues"],
    ["organizations/9919/members?page=2", "/orgs/{org}/members"],
    [
      "organizations/9919/team/7/members?page=2",
      "/orgs/{org}/teams/{team_slug}/members",
    ],
    ["user/583231/repos?page=2", "/users/{username}/repos"],
  ])("maps the pagination alias /%s", (path, template) => {
    expect(
      resolveRuntimeRoute("GET", `https://api.github.com/${path}`),
    ).toEqual({ kind: "resolved", route: { method: "GET", template } });
  });

  it("treats HEAD as the GET route it mirrors", () => {
    expect(
      resolveRuntimeRoute("HEAD", "https://api.github.com/repos/o/r/issues"),
    ).toEqual({
      kind: "resolved",
      route: { method: "GET", template: "/repos/{owner}/{repo}/issues" },
    });
  });

  it("recognizes the upload host", () => {
    expect(
      resolveRuntimeRoute(
        "POST",
        "https://uploads.github.com/repos/o/r/releases/1/assets?name=a.zip",
      ),
    ).toEqual({
      kind: "resolved",
      route: {
        method: "POST",
        template: "/repos/{owner}/{repo}/releases/{release_id}/assets",
      },
    });
  });

  it("round-trips every documented route", () => {
    for (const { method, template } of GITHUB_REST_CATALOG_ENTRIES) {
      const path = template.replaceAll(/\{[^}]+\}/gu, "1");
      expect(
        resolveRuntimeRoute(method, `https://api.github.com${path}`),
        `${method} ${path}`,
      ).toEqual({ kind: "resolved", route: { method, template } });
    }
  });

  it("prefers a literal endpoint over an equally shaped placeholder", () => {
    expect(
      resolveRuntimeRoute(
        "GET",
        "https://api.github.com/repos/owner/repo/releases/latest",
      ),
    ).toEqual({
      kind: "resolved",
      route: {
        method: "GET",
        template: "/repos/{owner}/{repo}/releases/latest",
      },
    });
  });

  it("fails closed when two catalog templates are equally specific", () => {
    const entries = [
      route("/repos/{owner}/{repo}/things/{thing_id}"),
      route("/repos/{account}/{project}/things/{item_id}"),
    ];

    expect(
      resolveRuntimeRoute(
        "GET",
        "https://api.github.com/repos/private/private/things/42",
        { entries },
      ),
    ).toEqual({
      kind: "unresolved",
      method: "GET",
      reason: "unresolved_route",
    });
  });

  it("ignores non-GitHub origins and fails closed for unknown GitHub REST paths", () => {
    expect(
      resolveRuntimeRoute(
        "GET",
        "https://example.com/repos/owner/repo/issues",
      ),
    ).toEqual({ kind: "ignored" });
    expect(
      resolveRuntimeRoute(
        "GET",
        "https://api.github.com/repos/private/identity/nope",
      ),
    ).toEqual({
      kind: "unresolved",
      method: "GET",
      reason: "unresolved_route",
    });
  });

  it.each([
    ["https://api.github.local", "https://api.github.local/repos/o/r/issues"],
    ["https://ghe.test/api/v3", "https://ghe.test/api/v3/repos/o/r/issues"],
    ["http://localhost:3000/", "http://localhost:3000/repos/o/r/issues"],
    ["http://127.0.0.1", "http://127.0.0.1:49152/repos/o/r/issues"],
    ["http://[::1]", "http://[::1]:49152/repos/o/r/issues"],
  ])("counts a server named with --api-url %s", (input, url) => {
    expect(
      resolveRuntimeRoute("GET", url, { apiUrl: parseApiUrl(input) }),
    ).toEqual({
      kind: "resolved",
      route: { method: "GET", template: "/repos/{owner}/{repo}/issues" },
    });
  });

  it.each([
    ["https://api.github.local", "http://api.github.local/repos/o/r/issues"],
    ["https://api.github.local", "https://api.github.local:8443/repos/o/r/issues"],
    ["https://ghe.test/api/v3", "https://ghe.test/repos/o/r/issues"],
    ["https://ghe.test/api/v3", "https://ghe.test/api/v30/repos/o/r/issues"],
    ["http://localhost:3000", "http://localhost:3001/repos/o/r/issues"],
  ])("ignores what --api-url %s does not cover", (input, url) => {
    expect(
      resolveRuntimeRoute("GET", url, { apiUrl: parseApiUrl(input) }),
    ).toEqual({ kind: "ignored" });
  });

  it.each([
    "localhost:3000",
    "ftp://github.test",
    "https://user:secret@github.test",
    "https://github.test/?token=secret",
    "",
  ])("refuses %j as an --api-url", (input) => {
    expect(parseApiUrl(input)).toBeNull();
  });

  it("classifies GitHub GraphQL without retaining the URL", () => {
    const result = resolveRuntimeRoute(
      "POST",
      "https://api.github.com/graphql?query=private",
    );
    expect(result).toEqual({
      kind: "unresolved",
      method: "POST",
      reason: "graphql",
    });
    expect(JSON.stringify(result)).not.toContain("private");
  });
});

function route(template: string): Pick<CatalogEntry, "method" | "template"> {
  return { method: "GET", template };
}
