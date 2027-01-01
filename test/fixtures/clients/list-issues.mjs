// Lists issues once through the client named on the command line.
import { generateKeyPairSync } from "node:crypto";
import { channel } from "node:diagnostics_channel";
import { request } from "node:https";
import vm from "node:vm";

import { createAppAuth } from "@octokit/auth-app";
import { Octokit } from "@octokit/core";
import axios from "axios";
import nock from "nock";

const ROUTE = "GET /repos/{owner}/{repo}/issues";
const PARAMETERS = { owner: "private-owner", repo: "private-repository" };
const URL = "https://api.github.com/repos/private-owner/private-repository/issues";

const OCTOKIT_FILE = "/app/node_modules/@octokit/request/dist-node/index.js";
const OCTOKIT_SCOPE = ["fetch", "requestOptions", "process"];
const OCTOKIT_SOURCE = "return fetch(requestOptions.url, {});";

const mockedFetch = async () =>
  new Response("[]", {
    headers: {
      "content-type": "application/json",
      "x-accepted-github-permissions": "issues=read",
    },
  });

nock.disableNetConnect();
const api = () =>
  nock("https://api.github.com")
    .get("/repos/private-owner/private-repository/issues")
    .reply(200, [], { "x-accepted-github-permissions": "issues=read" });

const clients = {
  async "global fetch"() {
    api();
    await fetch(URL);
  },
  async "Octokit with nock"() {
    api();
    await new Octokit().request(ROUTE, PARAMETERS);
  },
  async "Octokit after globalThis.fetch is replaced"() {
    globalThis.fetch = mockedFetch;
    await new Octokit().request(ROUTE, PARAMETERS);
  },
  async "Octokit with a request.fetch option"() {
    await new Octokit({ request: { fetch: mockedFetch } }).request(
      ROUTE,
      PARAMETERS,
    );
  },
  // Jest compiles modules this way, with its own globals and a copy of process.
  async "Octokit compiled by vm.compileFunction"() {
    const send = vm.compileFunction(OCTOKIT_SOURCE, OCTOKIT_SCOPE, {
      filename: OCTOKIT_FILE,
    });
    await send(mockedFetch, { url: URL }, process);
  },
  async "Octokit compiled by vm.Script"() {
    const script = new vm.Script(
      `(function (${OCTOKIT_SCOPE}) {${OCTOKIT_SOURCE}})`,
      { filename: OCTOKIT_FILE },
    );
    const send = script.runInNewContext();
    await send(mockedFetch, { url: URL }, process);
  },
  async "Octokit as a GitHub App installation"() {
    nock("https://api.github.com")
      .post("/app/installations/5/access_tokens")
      .reply(201, {
        token: "private-token",
        expires_at: new Date(Date.now() + 3_600_000).toISOString(),
        permissions: { issues: "read" },
        repository_selection: "all",
      });
    api();
    const { privateKey } = generateKeyPairSync("rsa", {
      modulusLength: 2048,
      privateKeyEncoding: { type: "pkcs8", format: "pem" },
      publicKeyEncoding: { type: "spki", format: "pem" },
    });
    await new Octokit({
      authStrategy: createAppAuth,
      auth: { appId: 1, privateKey, installationId: 5 },
    }).request(ROUTE, PARAMETERS);
  },
  async axios() {
    api();
    await axios.get(URL);
  },
  // got writes the body first and can end the request after the answer.
  async "a request answered before it ends"() {
    nock("https://api.github.com")
      .post("/repos/private-owner/private-repository/issues")
      .reply(201, {});
    const options = { method: "POST", headers: { "content-length": 2 } };
    await new Promise((resolve, reject) => {
      const sent = request(URL, options, (response) => {
        sent.end();
        response.resume().on("end", resolve);
      }).on("error", reject);
      sent.write("{}");
    });
  },
  async "a request that fails after its response"() {
    api();
    await new Promise((resolve, reject) => {
      const sent = request(URL, (response) => {
        response.on("error", () => {}).resume();
        channel("http.client.request.error").publish({ request: sent });
        resolve();
      }).on("error", reject);
      sent.end();
    });
  },
  async "node:https"() {
    api();
    await new Promise((resolve, reject) => {
      request(URL, (response) => response.resume().on("end", resolve))
        .on("error", reject)
        .end();
    });
  },
};

await clients[process.argv[2]]();
