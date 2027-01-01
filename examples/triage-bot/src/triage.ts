import type { Octokit } from "@octokit/core";

export type Issue = {
  owner: string;
  repo: string;
  number: number;
  title: string;
};

/** Labels a new issue using the words listed in the repository's config file. */
export async function triage(octokit: Octokit, issue: Issue): Promise<string> {
  const { owner, repo, number: issue_number } = issue;
  const { data: config } = await octokit.request(
    "GET /repos/{owner}/{repo}/contents/{path}",
    { owner, repo, path: ".github/triage.json" },
  );
  if (Array.isArray(config) || !("content" in config)) {
    throw new Error(".github/triage.json is not a file.");
  }
  const labels: Record<string, string> = JSON.parse(
    Buffer.from(config.content, "base64").toString("utf8"),
  );
  const title = issue.title.toLowerCase();
  const word = Object.keys(labels).find((candidate) => title.includes(candidate));
  const label = labels[word ?? ""] ?? "needs-triage";

  await octokit.request(
    "POST /repos/{owner}/{repo}/issues/{issue_number}/labels",
    { owner, repo, issue_number, labels: [label] },
  );
  await octokit.request(
    "POST /repos/{owner}/{repo}/issues/{issue_number}/comments",
    { owner, repo, issue_number, body: `Thanks, labeled as ${label}.` },
  );
  return label;
}
