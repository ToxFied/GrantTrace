import type { RouteTable } from "../routes/table.js";
import {
  GITHUB_REST_CATALOG_ENTRIES,
  type CatalogEntry,
} from "./entries.js";

type Entry = Required<CatalogEntry>;

const entriesByName = new Map<string, Entry>(
  GITHUB_REST_CATALOG_ENTRIES.flatMap((entry) =>
    entry.octokit.map((name) => [name, entry]),
  ),
);

/**
 * Finds GitHub operations named in source text: `octokit.rest.issues.create`,
 * `"GET /repos/{owner}/{repo}"`, or a pasted URL. This reads names, it does not
 * run anything, so it is a first guess and never evidence.
 */
export function findMentionedOperations(
  source: string,
  routes: RouteTable,
): { entries: Entry[]; graphql: boolean } {
  const code = withoutComments(source);
  const entries = new Set<Entry>();

  // The lookahead lets pairs overlap, so `rest.issues` never hides `issues.get`.
  for (const [, namespace, method] of code.matchAll(
    /\b(?=([a-zA-Z]+)\s*\.\s*([a-zA-Z]+)\b)/gu,
  )) {
    const entry = entriesByName.get(`${namespace}.${method}`);
    if (entry !== undefined) {
      entries.add(entry);
    }
  }
  for (const [, method = "GET", path = ""] of code.matchAll(
    /(?:\b(GET|POST|PUT|PATCH|DELETE)\s+)?(?:https:\/\/(?:api|uploads)\.github\.com)?(\/[\w{}.$:@/~%-]+)/gu,
  )) {
    const route = routes.match(method, path.replaceAll(/\$?\{[^{}]*\}/gu, "x"));
    const entry = GITHUB_REST_CATALOG_ENTRIES.find(
      (candidate) =>
        candidate.method === route?.method &&
        candidate.template === route.template,
    );
    if (entry !== undefined) {
      entries.add(entry);
    }
  }
  return {
    entries: [...entries],
    graphql: /\.graphql\b|\/graphql\b/u.test(code),
  };
}

function withoutComments(source: string): string {
  return source
    .replaceAll(/\/\*[\s\S]*?\*\//gu, " ")
    .replaceAll(/(^|[^:"'`\w])\/\/.*$/gmu, "$1");
}
