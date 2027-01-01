// A small App handler against a mocked GitHub, used for the CLI screenshots.
import { Octokit } from "@octokit/core";

const octokit = new Octokit({
  request: { fetch: async () => Response.json({ ok: true }) },
});
const repository = { owner: "acme", repo: "api" };
const issue = { ...repository, issue_number: 42 };

await octokit.request("GET /repos/{owner}/{repo}/contents/{path}", {
  ...repository,
  path: ".github/triage.yml",
});
await octokit.request(
  "POST /repos/{owner}/{repo}/issues/{issue_number}/labels",
  { ...issue, labels: ["bug"] },
);
await octokit.request(
  "POST /repos/{owner}/{repo}/issues/{issue_number}/comments",
  { ...issue, body: "Thanks, triaged." },
);

if (process.argv.includes("--commit-labels")) {
  await octokit.request("PUT /repos/{owner}/{repo}/contents/{path}", {
    ...repository,
    path: "labels.json",
    message: "Update labels",
    content: "e30=",
  });
}
