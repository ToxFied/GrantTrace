import type { PermissionCatalog } from "../evidence/catalog.js";
import { GITHUB_REST_CATALOG_ENTRIES } from "../evidence/entries.js";
import type { CanonicalRoute } from "../permissions/types.js";

const SUPPORTED_METHODS = new Set([
  "DELETE",
  "GET",
  "HEAD",
  "PATCH",
  "POST",
  "PUT",
]);

// `/app` or `/rate_limit` carry no parameters, and neither does a concrete
// `/repos/acme/payments`. Only documented ones may be stored.
const PARAMETERLESS_TEMPLATES: ReadonlySet<string> = new Set(
  GITHUB_REST_CATALOG_ENTRIES.map((entry) => entry.template).filter(
    (template) => !template.includes("{"),
  ),
);

export type RouteResolution =
  | {
      kind: "resolved";
      route: CanonicalRoute;
    }
  | {
      kind: "unresolved";
      method: string;
      reason: "graphql" | "unresolved_route" | "unsupported_api";
    };

export function safeMethod(method: unknown): string {
  if (typeof method !== "string") {
    return "UNKNOWN";
  }

  const normalized = method.toUpperCase();
  return SUPPORTED_METHODS.has(normalized) ? normalized : "UNKNOWN";
}

/**
 * Resolves the URL an Octokit hook sees before expansion. That is usually a
 * template, but pagination passes a concrete absolute URL. Either way only the
 * catalog's own template is returned, never the input.
 */
export function resolveSafeRoute(
  methodInput: unknown,
  urlInput: unknown,
  catalog: PermissionCatalog,
  baseUrl?: string,
): RouteResolution {
  const method = safeMethod(methodInput);
  const unresolved: RouteResolution = {
    kind: "unresolved",
    method,
    reason: "unresolved_route",
  };
  if (method === "UNKNOWN" || typeof urlInput !== "string") {
    return unresolved;
  }

  const path = relativePath(urlInput, baseUrl);
  if (path === null) {
    return unresolved;
  }
  if (path === "/graphql") {
    return { ...unresolved, reason: "graphql" };
  }

  const exact = { method, template: path };
  if (isSyntacticallySafeTemplate(path) && catalog.has(exact)) {
    return { kind: "resolved", route: exact };
  }
  const route = catalog.match(
    method,
    path.replaceAll(/\{([a-z][a-z0-9_]*)\}/giu, "$1"),
  );
  return route === null ? unresolved : { kind: "resolved", route };
}

export function isSyntacticallySafeTemplate(value: string): boolean {
  if (PARAMETERLESS_TEMPLATES.has(value)) {
    return true;
  }
  if (
    value.length === 0 ||
    value.length > 256 ||
    !value.startsWith("/") ||
    value.includes("?") ||
    value.includes("#") ||
    value.includes("\\") ||
    value.includes("//") ||
    value.includes("..") ||
    !value.includes("{")
  ) {
    return false;
  }

  const segments = value.slice(1).split("/");
  return segments.every(
    (segment) =>
      /^[a-zA-Z][a-zA-Z0-9._~-]*$/u.test(segment) ||
      /^\{[a-z][a-z0-9_]*\}$/u.test(segment),
  );
}

function relativePath(url: string, baseUrl: string | undefined): string | null {
  const withoutQuery = url.split(/[?#]/u, 1)[0] ?? "";
  if (withoutQuery.startsWith("/")) {
    return withoutQuery;
  }
  const prefix = baseUrl?.replace(/\/+$/u, "");
  return prefix !== undefined && withoutQuery.startsWith(`${prefix}/`)
    ? withoutQuery.slice(prefix.length)
    : null;
}
