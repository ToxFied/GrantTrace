import {
  GITHUB_EVENT_REQUIREMENTS,
  GITHUB_REST_CATALOG_ENTRIES,
  type CatalogEntry,
} from "../evidence/entries.js";
import { githubPermissionCatalog } from "../evidence/catalog.js";
import { formatRequirement, page } from "../reporting/terminal.js";
import { writeLine, type CliContext } from "./context.js";
import { ExitCode, type ExitCodeValue } from "./exit-codes.js";

const METHODS = ["GET", "POST", "PATCH", "PUT", "DELETE"] as const;
const HELP = [
  "Show which permission a GitHub request or webhook event needs",
  "",
  "Usage",
  "  granttrace explain [METHOD] <path or URL>",
  "  granttrace explain <Octokit method>",
  "  granttrace explain <webhook event>",
  "",
  "Examples",
  "  granttrace explain GET /repos/acme/api/commits/main/check-runs",
  "  granttrace explain issues.createComment",
  "  granttrace explain issue_comment",
  "",
  "Works anywhere, with no setup and no network access.",
  "",
].join("\n");

type Entry = Required<CatalogEntry>;

export async function runExplain(
  args: string[],
  context: CliContext,
): Promise<ExitCodeValue> {
  if (args.length === 1 && (args[0] === "--help" || args[0] === "-h")) {
    writeLine(context.stdout, HELP);
    return ExitCode.success;
  }
  // Octokit routes are often pasted as one quoted "PUT /path" string.
  const [first = "", second, ...rest] = args.join(" ").trim().split(/\s+/u);
  const method = METHODS.find((name) => name === first.toUpperCase());
  const target = second === undefined ? first : second;
  if (
    target === "" ||
    target.startsWith("-") ||
    rest.length > 0 ||
    (second !== undefined && method === undefined)
  ) {
    writeLine(context.stderr, HELP);
    return ExitCode.usage;
  }

  const event = GITHUB_EVENT_REQUIREMENTS.get(target);
  if (event !== undefined) {
    writeLine(
      context.stdout,
      page(
        `Webhook event ${target}`,
        [`  Needs  ${formatRequirement(event)}`],
      ),
    );
    return ExitCode.success;
  }

  const entries = findEntries(target, method);
  if (entries.length === 0) {
    writeLine(
      context.stderr,
      page("GrantTrace explain: route not found", [
        "GitHub's REST reference has no matching route, Octokit method or event.",
      ]),
    );
    return ExitCode.usage;
  }
  writeLine(context.stdout, entries.map(renderEntry).join("\n"));
  return ExitCode.success;
}

function findEntries(
  target: string,
  method: (typeof METHODS)[number] | undefined,
): Entry[] {
  const name = target.replace(/^octokit\.(?:rest\.)?/u, "").toLowerCase();
  const byName = GITHUB_REST_CATALOG_ENTRIES.filter((entry) =>
    entry.octokit
      .map((candidate) => candidate.toLowerCase())
      // "createComment" alone finds it in every namespace.
      .some((candidate) => candidate === name || candidate.endsWith(`.${name}`)),
  );
  if (byName.length > 0) {
    return byName;
  }
  const path = pathOf(target);
  if (path === null) {
    return [];
  }
  return (method === undefined ? METHODS : [method]).flatMap((verb) => {
    const route = githubPermissionCatalog.match(verb, path);
    const entry = GITHUB_REST_CATALOG_ENTRIES.find(
      (candidate) =>
        candidate.method === route?.method &&
        candidate.template === route.template,
    );
    return entry === undefined ? [] : [entry];
  });
}

/** Accepts a template, a path, or a full URL, with or without a query. */
function pathOf(target: string): string | null {
  const path = target
    .replace(/^https:\/\/(?:api|uploads)\.github\.com(?=\/)/u, "")
    .replace(/[?#].*$/u, "");
  return path.startsWith("/")
    ? path.replaceAll(/\{([a-z][a-z0-9_]*)\}/giu, "$1")
    : null;
}

function renderEntry(entry: Entry): string {
  return page(`${entry.method} ${entry.template}`, [
    `  Needs    ${requirement(entry)}`,
    `  Token    ${tokenLabel(entry.token)}`,
    ...entry.octokit.map((name) => `  Octokit  octokit.rest.${name}`),
    `  Docs     ${entry.documentation}`,
  ]);
}

function requirement({ alternatives, token }: Entry): string {
  if (token === "unsupported") {
    return "nothing helps, GitHub Apps cannot call this route";
  }
  return alternatives === null
    ? "unknown, GitHub publishes no permissions for this route"
    : formatRequirement(alternatives);
}

function tokenLabel(token: Entry["token"]): string {
  switch (token) {
    case "installation":
      return "installation token";
    case "user":
      return "user access token only";
    case "app":
      return "the App's own JWT";
    case "client":
      return "the App's client ID and secret";
    case "public":
      return "none needed";
    case "unsupported":
      return "none a GitHub App has";
  }
}
