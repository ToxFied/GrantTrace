import { writeSync } from "node:fs";

import { appendObservation } from "../contract/observation-file.js";
import type { Observation } from "../contract/observation.js";
import { GITHUB_REST_SOURCE } from "../evidence/github-rest.generated.js";
import type { RecorderConfig } from "../octokit/config.js";
import {
  parseAcceptedPermissionsHeader,
  PermissionEvidenceError,
} from "../permissions/header.js";
import type { RouteResolution } from "../routes/canonical.js";
import { suggestApiUrl } from "../runtime/api-url.js";
import {
  parseRequestUrl,
  resolveRuntimeRoute,
  type RuntimeRouteResolution,
} from "../runtime/route.js";
import { RecorderPersistenceError } from "./errors.js";
import { noteStarted } from "./session.js";
import { noteSkippedHost } from "./skipped-hosts.js";
import { markRecorderLoaded } from "./state.js";

export const PERMISSIONS_HEADER = "x-accepted-github-permissions";
export const API_VERSION_HEADER = "x-github-api-version";

/** What a transport saw. Mocks may leave any of it out. */
export type RecordedResponse = {
  status: unknown;
  permissions: unknown;
};

/**
 * Turns one GitHub request into one stored observation. Every transport hands
 * over a resolved route, so no URL, header or body gets this far.
 */
export class Recorder {
  readonly #config: RecorderConfig;
  readonly #skippedHosts = new Set<string>();
  readonly #shown = new Set<string>();
  #failed = false;

  public constructor(config: RecorderConfig) {
    this.#config = config;
    markRecorderLoaded(config);
  }

  public get catalog(): RecorderConfig["catalog"] {
    return this.#config.catalog;
  }

  /** Matches a request against GitHub's routes, or ignores it. */
  public resolve(method: unknown, input: unknown): RuntimeRouteResolution {
    const resolution = resolveRuntimeRoute(method, input, {
      apiUrl: this.#config.apiUrl,
    });
    if (
      this.#config.showUnknown &&
      resolution.kind === "unresolved" &&
      resolution.reason === "unresolved_route"
    ) {
      this.#show(resolution.method, parseRequestUrl(input));
    }
    return resolution;
  }

  /** Terminal only, on request. The query could hold a token, so it stays out. */
  #show(method: string, url: URL | null): void {
    const line = `GrantTrace: no documented route matches ${method} ${url?.pathname ?? ""}\n`;
    if (!this.#shown.has(line)) {
      this.#shown.add(line);
      try {
        // Test runners often capture process.stderr.
        writeSync(2, line);
      } catch {
        // The terminal is gone.
      }
    }
  }

  /** Remembers that Octokit called a host whose requests are not recorded. */
  public skip(url: URL | null): void {
    const host = url === null ? null : suggestApiUrl(url);
    if (host !== null && !this.#skippedHosts.has(host)) {
      this.#skippedHosts.add(host);
      noteSkippedHost(this.#config.sessionDirectory, host);
    }
  }

  /**
   * Call when a request is sent, then call the result with its response.
   * `describe` runs both times, because Octokit hooks can still change headers.
   */
  public start(
    describe: () => { resolution: RouteResolution; apiVersion: unknown },
  ): (response: RecordedResponse | null) => void {
    let saved: () => void;
    try {
      saved = noteStarted(
        this.#config.observationsFile,
        this.#observe(describe(), null),
      );
    } catch {
      this.#failed = true;
    }
    return (response) => {
      const observation = this.#observe(describe(), response);
      try {
        if (this.#failed) {
          throw new RecorderPersistenceError();
        }
        appendObservation(this.#config.observationsFile, observation);
        saved();
      } catch {
        // One lost observation makes the whole recording incomplete.
        this.#failed = true;
        throw new RecorderPersistenceError();
      }
    };
  }

  #observe(
    request: { resolution: RouteResolution; apiVersion: unknown },
    response: RecordedResponse | null,
  ): Observation {
    const resolution = supportedResolution(request);
    const status = response?.status;
    const common = {
      schemaVersion: 1,
      scenario: this.#config.scenario,
      status: isHttpStatus(status) ? status : null,
    } as const;
    if (resolution.kind === "unresolved") {
      return {
        ...common,
        method: resolution.method as Observation["method"],
        routeTemplate: null,
        requirements: null,
        evidenceSource: "none",
        finding: resolution.reason,
      };
    }

    const route = {
      ...common,
      method: resolution.route.method as Observation["method"],
      routeTemplate: resolution.route.template,
    };
    const header = response?.permissions;
    if (typeof header !== "string") {
      return {
        ...route,
        requirements: null,
        evidenceSource: "none",
        finding: "missing_evidence",
      };
    }
    try {
      return {
        ...route,
        requirements: parseAcceptedPermissionsHeader(header),
        evidenceSource: "runtime_header",
        finding: null,
      };
    } catch (error) {
      if (!(error instanceof PermissionEvidenceError)) {
        throw error;
      }
      return {
        ...route,
        requirements: null,
        evidenceSource: "none",
        finding: "malformed_header",
      };
    }
  }
}

function supportedResolution({
  resolution,
  apiVersion,
}: {
  resolution: RouteResolution;
  apiVersion: unknown;
}): RouteResolution {
  return isSupportedApiVersion(apiVersion)
    ? resolution
    : {
        kind: "unresolved",
        method:
          resolution.kind === "resolved"
            ? resolution.route.method
            : resolution.method,
        reason: "unsupported_api",
      };
}

/** GitHub publishes the same permissions for every version listed here. */
function isSupportedApiVersion(version: unknown): boolean {
  if (version === null || version === undefined) {
    return true;
  }
  const supported: readonly string[] = GITHUB_REST_SOURCE.apiVersions;
  return supported.includes(String(version).trim());
}

function isHttpStatus(status: unknown): status is number {
  return (
    typeof status === "number" &&
    Number.isInteger(status) &&
    status >= 100 &&
    status <= 599
  );
}
