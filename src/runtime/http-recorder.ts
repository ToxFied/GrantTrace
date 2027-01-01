import { subscribe, unsubscribe } from "node:diagnostics_channel";
import type { ClientRequest, IncomingMessage } from "node:http";

import {
  API_VERSION_HEADER,
  PERMISSIONS_HEADER,
  type Recorder,
} from "../recorder/recorder.js";
import { isAutomaticCaptureSuppressed } from "../recorder/suppression.js";
import { isGitHubUrl, parseRequestUrl } from "./route.js";

// Node publishes "start" once the request has ended. Mocks can answer before that.
const CREATED = "http.client.request.created";
const FINISH = "http.client.response.finish";
const ERROR = "http.client.request.error";

/**
 * Observes clients built on node:http, such as axios, got and node-fetch,
 * through Node's own diagnostics channels. The global fetch does not use them.
 */
export function installHttpRecorder(recorder: Recorder): () => void {
  const pending = new WeakMap<
    ClientRequest,
    ReturnType<Recorder["start"]>
  >();

  const onCreated = (message: unknown): void => {
    const { request } = message as { request: ClientRequest };
    if (isAutomaticCaptureSuppressed()) {
      return;
    }
    const url = requestUrl(request);
    const resolution = recorder.resolve(request.method, url);
    if (resolution.kind !== "ignored") {
      pending.set(
        request,
        recorder.start(() => ({
          resolution,
          apiVersion: request.getHeader(API_VERSION_HEADER),
        })),
      );
    } else if (String(request.getHeader("user-agent")).includes("octokit")) {
      recorder.skip(parseRequestUrl(url));
    }
  };
  const settle = (request: ClientRequest, response: IncomingMessage | null) => {
    const finish = pending.get(request);
    // The connection can still fail after the response has started.
    pending.delete(request);
    finish?.(
      response === null
        ? null
        : {
            status: response.statusCode,
            permissions: isGitHubUrl(requestUrl(request))
              ? response.headers[PERMISSIONS_HEADER]
              : null,
          },
    );
  };
  const onFinish = (message: unknown): void => {
    const { request, response } = message as {
      request: ClientRequest;
      response: IncomingMessage;
    };
    settle(request, response);
  };
  const onError = (message: unknown): void => {
    settle((message as { request: ClientRequest }).request, null);
  };

  subscribe(CREATED, onCreated);
  subscribe(FINISH, onFinish);
  subscribe(ERROR, onError);
  return () => {
    unsubscribe(CREATED, onCreated);
    unsubscribe(FINISH, onFinish);
    unsubscribe(ERROR, onError);
  };
}

function requestUrl(request: ClientRequest): string {
  const host = request.getHeader("host") ?? request.host;
  return `${request.protocol}//${String(host)}${request.path}`;
}
