import type { Octokit } from "@octokit/core";

import {
  API_VERSION_HEADER,
  PERMISSIONS_HEADER,
  Recorder,
  type RecordedResponse,
} from "../recorder/recorder.js";
import { withoutAutomaticCapture } from "../recorder/suppression.js";
import { resolveSafeRoute } from "../routes/canonical.js";
import {
  loadRecorderConfig,
  type RecorderConfig,
} from "./config.js";

export { RecorderPersistenceError } from "../recorder/errors.js";

export function grantTrace(octokit: Octokit): void {
  const config = loadRecorderConfig(process.env);
  if (config !== null) {
    createGrantTracePlugin(config)(octokit);
  }
}

export function createGrantTracePlugin(config: RecorderConfig) {
  let recorder: Recorder | null = null;

  return function configuredGrantTrace(octokit: Octokit): void {
    const active = (recorder ??= new Recorder(config));

    octokit.hook.wrap("request", async (request, options) => {
      const settle = active.start(() => ({
        resolution: resolveSafeRoute(
          options.method,
          options.url,
          active.catalog,
          options.baseUrl,
        ),
        apiVersion: options.headers[API_VERSION_HEADER],
      }));

      let response;
      try {
        response = await withoutAutomaticCapture(() => request(options));
      } catch (error) {
        settle(
          recordedResponse(
            typeof error === "object" && error !== null && "response" in error
              ? error.response
              : null,
          ),
        );
        throw error;
      }
      settle(recordedResponse(response));
      return response;
    });
  };
}

function recordedResponse(value: unknown): RecordedResponse | null {
  if (
    typeof value !== "object" ||
    value === null ||
    !("status" in value) ||
    !("headers" in value) ||
    typeof value.headers !== "object" ||
    value.headers === null
  ) {
    return null;
  }
  return {
    status: value.status,
    permissions: (value.headers as Record<string, unknown>)[PERMISSIONS_HEADER],
  };
}
