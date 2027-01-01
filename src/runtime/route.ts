import { githubPermissionCatalog } from "../evidence/catalog.js";
import type { CanonicalRoute } from "../permissions/types.js";
import { safeMethod, type RouteResolution } from "../routes/canonical.js";
import { RouteTable } from "../routes/table.js";
import { pathBelowApiUrl } from "./api-url.js";

export type RuntimeRouteResolution =
  | RouteResolution
  | {
      kind: "ignored";
    };

const GITHUB_REST_ORIGINS: ReadonlySet<string> = new Set([
  "https://api.github.com",
  // Release assets are the one REST operation served from another host.
  "https://uploads.github.com",
]);
const MAX_URL_LENGTH = 8_192;

export function resolveRuntimeRoute(
  methodInput: unknown,
  urlInput: unknown,
  {
    apiUrl = null,
    entries,
  }: { apiUrl?: string | null; entries?: readonly CanonicalRoute[] } = {},
): RuntimeRouteResolution {
  const url = parseRequestUrl(urlInput);
  const path =
    url === null
      ? null
      : GITHUB_REST_ORIGINS.has(url.origin)
        ? url.pathname
        : apiUrl === null
          ? null
          : pathBelowApiUrl(url, apiUrl);
  if (path === null) {
    return { kind: "ignored" };
  }

  const method = safeMethod(methodInput);
  if (method === "UNKNOWN") {
    return { kind: "unresolved", method, reason: "unresolved_route" };
  }
  if (path === "/graphql") {
    return { kind: "unresolved", method, reason: "graphql" };
  }

  const routes =
    entries === undefined ? githubPermissionCatalog : new RouteTable(entries);
  const route = routes.match(method, path);
  return route === null
    ? { kind: "unresolved", method, reason: "unresolved_route" }
    : { kind: "resolved", route };
}

/** Only GitHub's own answer counts as evidence, not a stand-in's. */
export function isGitHubUrl(input: unknown): boolean {
  const url = parseRequestUrl(input);
  return url !== null && GITHUB_REST_ORIGINS.has(url.origin);
}

export function parseRequestUrl(input: unknown): URL | null {
  let value: string;
  if (typeof input === "string") {
    value = input;
  } else if (input instanceof URL) {
    value = input.href;
  } else if (
    // Not `instanceof Request`: undici and test environments ship their own.
    typeof input === "object" &&
    input !== null &&
    "url" in input &&
    typeof input.url === "string"
  ) {
    value = input.url;
  } else {
    return null;
  }

  if (value.length > MAX_URL_LENGTH) {
    return null;
  }
  try {
    return new URL(value);
  } catch {
    return null;
  }
}
