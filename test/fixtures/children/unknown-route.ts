import { Octokit } from "@octokit/core";

const octokit = new Octokit({
  request: { fetch: async () => Response.json({}) },
});
await octokit.request("GET /marketplace_listing/plan?token=secret");
