import type { RecorderConfig } from "../octokit/config.js";
import {
  API_VERSION_HEADER,
  PERMISSIONS_HEADER,
  Recorder,
} from "../recorder/recorder.js";
import {
  isAutomaticCaptureSuppressed,
  withoutAutomaticCapture,
} from "../recorder/suppression.js";
import { isGitHubUrl } from "./route.js";

type Fetch = typeof globalThis.fetch;

export function installFetchRecorder(
  config: RecorderConfig,
  target: { fetch: Fetch } = globalThis,
  recorder = new Recorder(config),
): () => void {
  const original = target.fetch;
  const instrumented = recordFetch(recorder, original);
  target.fetch = instrumented;

  return () => {
    if (target.fetch === instrumented) {
      target.fetch = original;
    }
  };
}

/** Wraps any fetch-shaped function, real or mocked, without changing calls. */
export function recordFetch(
  recorder: Recorder,
  original: Fetch,
  onIgnored?: (input: Parameters<Fetch>[0]) => void,
): Fetch {
  return async function grantTraceFetch(
    this: unknown,
    input: Parameters<Fetch>[0],
    init?: Parameters<Fetch>[1],
  ): Promise<Response> {
    if (isAutomaticCaptureSuppressed()) {
      return original.call(this, input, init);
    }
    const resolution = recorder.resolve(effectiveMethod(input, init), input);
    if (resolution.kind === "ignored") {
      onIgnored?.(input);
      return original.call(this, input, init);
    }

    const apiVersion = effectiveHeader(input, init, API_VERSION_HEADER);
    const settle = recorder.start(() => ({ resolution, apiVersion }));
    let response: Response;
    try {
      // A mock can call the real fetch underneath. Count that request once.
      response = await withoutAutomaticCapture(() =>
        original.call(this, input, init),
      );
    } catch (error) {
      settle(null);
      throw error;
    }
    settle({
      status: response?.status,
      permissions: isGitHubUrl(input)
        ? responseHeader(response, PERMISSIONS_HEADER)
        : null,
    });
    return response;
  };
}

function effectiveMethod(
  input: Parameters<Fetch>[0],
  init: Parameters<Fetch>[1],
): string {
  return init?.method ?? (isRequestLike(input) ? input.method : "GET");
}

function effectiveHeader(
  input: Parameters<Fetch>[0],
  init: Parameters<Fetch>[1],
  name: string,
): string | null {
  const headers =
    init?.headers ?? (isRequestLike(input) ? input.headers : undefined);
  try {
    return new Headers(headers).get(name);
  } catch {
    // The request itself reports invalid headers.
    return null;
  }
}

// Mocks often return `{ ok: true, json() {} }` with no headers at all.
function responseHeader(response: unknown, name: string): unknown {
  if (typeof response !== "object" || response === null) {
    return null;
  }
  const headers = (response as Partial<Response>).headers;
  return typeof headers?.get === "function" ? headers.get(name) : null;
}

function isRequestLike(input: unknown): input is Request {
  return (
    typeof input === "object" &&
    input !== null &&
    "url" in input &&
    "method" in input
  );
}
