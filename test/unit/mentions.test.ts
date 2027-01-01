import { describe, expect, it } from "vitest";

import { GITHUB_REST_CATALOG_ENTRIES } from "../../src/evidence/entries.js";
import { findMentionedOperations } from "../../src/evidence/mentions.js";
import { RouteTable } from "../../src/routes/table.js";

const routes = new RouteTable(GITHUB_REST_CATALOG_ENTRIES);

describe("finding GitHub operations in source text", () => {
  it.each([
    ["octokit.rest.issues.createComment({})", "POST /repos/{owner}/{repo}/issues/{issue_number}/comments"],
    ["context.octokit.rest.issues.createComment({})", "POST /repos/{owner}/{repo}/issues/{issue_number}/comments"],
    ["octokit.rest.issues\n  .createComment({})", "POST /repos/{owner}/{repo}/issues/{issue_number}/comments"],
    ["context.octokit.issues.createComment({})", "POST /repos/{owner}/{repo}/issues/{issue_number}/comments"],
    ["github.paginate(github.rest.pulls.list, {})", "GET /repos/{owner}/{repo}/pulls"],
    ['octokit.request("PUT /repos/{owner}/{repo}/contents/{path}", {})', "PUT /repos/{owner}/{repo}/contents/{path}"],
    ["fetch(`https://api.github.com/repos/${o}/${r}/commits/${sha}/check-runs`)", "GET /repos/{owner}/{repo}/commits/{ref}/check-runs"],
    ["fetch(`https://api.github.com/repos/${repo.owner}/${repo.name}/pulls?state=open`)", "GET /repos/{owner}/{repo}/pulls"],
  ])("reads %s", (code, expected) => {
    expect(mentioned(code)).toEqual([expected]);
  });

  it("ignores comments, other APIs and unrelated member calls", () => {
    expect(
      mentioned(`
        // octokit.rest.issues.create()
        /* "DELETE /repos/{owner}/{repo}" */
        import x from "./issues/create.js";
        fetch("https://example.com/repos/a/b/issues");
        console.log(issues.length);
      `),
    ).toEqual([]);
  });

  it("reports GraphQL, which has no published permissions", () => {
    expect(
      findMentionedOperations("await octokit.graphql(query)", routes).graphql,
    ).toBe(true);
  });
});

function mentioned(code: string): string[] {
  return findMentionedOperations(code, routes).entries.map(
    ({ method, template }) => `${method} ${template}`,
  );
}
