import type { CanonicalRoute } from "../permissions/types.js";

type RouteNode = {
  literals: Map<string, RouteNode>;
  parameter: RouteNode | null;
  multiSegment: RouteNode | null;
  /** Null marks two templates that no URL can tell apart. */
  templates: Map<string, string | null>;
};

/** Parameters GitHub accepts with unescaped slashes, such as `heads/main`. */
const MULTI_SEGMENT_PARAMETERS = new Set([
  "{basehead}",
  "{branch}",
  "{dir}",
  "{path}",
  "{ref}",
]);
const MAX_SEGMENTS = 128;

/**
 * Maps concrete URL paths to documented route templates.
 *
 * At every segment a literal beats a single parameter, which beats a
 * multi-segment parameter. That makes `commits/main/check-runs` resolve to
 * `commits/{ref}/check-runs` and not to `commits/{ref}`, which needs a
 * different permission.
 */
export class RouteTable {
  readonly #root = createNode();

  public constructor(routes: Iterable<CanonicalRoute>) {
    for (const route of routes) {
      this.#add(route);
    }
  }

  public match(method: string, pathname: string): CanonicalRoute | null {
    const segments = decodeSegments(pathname);
    if (segments === null) {
      return null;
    }
    for (const candidate of [segments, documentedForm(segments)]) {
      if (candidate === null) {
        continue;
      }
      // GitHub answers HEAD wherever it answers GET, under the same permission.
      for (const verb of method === "HEAD" ? ["HEAD", "GET"] : [method]) {
        const template = find(this.#root, candidate, 0, verb);
        if (template !== undefined) {
          return template === null ? null : { method: verb, template };
        }
      }
    }
    return null;
  }

  #add({ method, template }: CanonicalRoute): void {
    let node = this.#root;
    for (const segment of template.slice(1).split("/")) {
      if (MULTI_SEGMENT_PARAMETERS.has(segment)) {
        node = node.multiSegment ??= createNode();
      } else if (segment.startsWith("{")) {
        node = node.parameter ??= createNode();
      } else {
        const existing = node.literals.get(segment) ?? createNode();
        node.literals.set(segment, existing);
        node = existing;
      }
    }
    const verb = method.toUpperCase();
    const previous = node.templates.get(verb);
    node.templates.set(
      verb,
      previous === undefined || previous === template ? template : null,
    );
  }
}

function createNode(): RouteNode {
  return {
    literals: new Map(),
    parameter: null,
    multiSegment: null,
    templates: new Map(),
  };
}

function find(
  node: RouteNode,
  segments: readonly string[],
  index: number,
  method: string,
): string | null | undefined {
  const segment = segments[index];
  if (segment === undefined) {
    return node.templates.get(method);
  }

  const literal = node.literals.get(segment);
  if (literal !== undefined) {
    const found = find(literal, segments, index + 1, method);
    if (found !== undefined) {
      return found;
    }
  }
  if (node.parameter !== null && segment.length > 0) {
    const found = find(node.parameter, segments, index + 1, method);
    if (found !== undefined) {
      return found;
    }
  }
  if (node.multiSegment !== null) {
    for (let end = index + 1; end <= segments.length; end += 1) {
      const found = find(node.multiSegment, segments, end, method);
      if (found !== undefined) {
        return found;
      }
    }
  }
  return undefined;
}

/** Splits before decoding, so an escaped slash stays inside its segment. */
function decodeSegments(pathname: string): string[] | null {
  if (!pathname.startsWith("/")) {
    return null;
  }
  const raw = pathname.slice(1).split("/");
  // `GET /contents` and `GET /contents/` both list the repository root.
  if (raw.length === 4 && raw[0] === "repos" && raw[3] === "contents") {
    raw.push("");
  }
  if (raw.length > MAX_SEGMENTS) {
    return null;
  }
  const decoded: string[] = [];
  for (const segment of raw) {
    try {
      const value = decodeURIComponent(segment);
      if (/[\u0000-\u001f\u007f\\]/u.test(value)) {
        return null;
      }
      decoded.push(value);
    } catch {
      return null;
    }
  }
  return decoded;
}

/**
 * GitHub's pagination links use numeric aliases that its reference does not
 * list. Page 2 of `/repos/{owner}/{repo}/issues` is `/repositories/123/issues`.
 */
function documentedForm(segments: readonly string[]): string[] | null {
  const [root, id, next, team, ...afterTeam] = segments;
  if (id === undefined || !/^\d+$/u.test(id)) {
    return null;
  }
  const rest = segments.slice(2);
  if (root === "repositories") {
    return ["repos", id, id, ...rest];
  }
  if (root === "organizations") {
    return next === "team" && team !== undefined
      ? ["orgs", id, "teams", team, ...afterTeam]
      : ["orgs", id, ...rest];
  }
  return root === "user" ? ["users", id, ...rest] : null;
}
