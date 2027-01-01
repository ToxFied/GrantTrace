import { createServer } from "node:http";
import type { AddressInfo } from "node:net";

import { Octokit } from "@octokit/core";

const server = createServer((_request, response) => {
  response.writeHead(200, {
    "content-type": "application/json",
    "x-accepted-github-permissions": "administration=write",
  });
  response.end("[]");
});
await new Promise<void>((resolve) => {
  server.listen(0, "127.0.0.1", resolve);
});
const { port } = server.address() as AddressInfo;
await new Octokit({ baseUrl: `http://127.0.0.1:${port}` }).request(
  "GET /repos/{owner}/{repo}/issues",
  { owner: "private-owner", repo: "private-repository" },
);
server.close();
server.closeAllConnections();
