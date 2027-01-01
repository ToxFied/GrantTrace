import type {
  PermissionConjunction,
  PermissionDNF,
  PermissionLevel,
} from "../permissions/types.js";
import { GITHUB_EVENT_ROWS, GITHUB_REST_ROWS } from "./github-rest.generated.js";

/** The GitHub App credential an operation accepts. */
export type TokenKind =
  | "app"
  | "client"
  | "installation"
  | "public"
  | "unsupported"
  | "user";

export type CatalogEntry = {
  method: string;
  template: string;
  /** Null when GitHub documents the operation without permission data. */
  alternatives: PermissionDNF | null;
  documentation: string;
  token?: TokenKind;
  /** Octokit method names, such as `issues.createComment`. */
  octokit?: readonly string[];
};

/**
 * Every operation in GitHub's REST reference for the pinned API version.
 * This module has no Node dependencies, so the website runs it unchanged.
 */
export const GITHUB_REST_CATALOG_ENTRIES: readonly Required<CatalogEntry>[] =
  GITHUB_REST_ROWS.split("\n").map(parseRow);

/** What an App must hold before it can subscribe to each webhook event. */
export const GITHUB_EVENT_REQUIREMENTS: ReadonlyMap<string, PermissionDNF> =
  new Map(
    GITHUB_EVENT_ROWS.split("\n").map((row) => {
      const [event = "", requirement = ""] = row.split(" | ");
      return [event, parseRequirement(requirement) ?? [[]]];
    }),
  );

function parseRow(row: string): Required<CatalogEntry> {
  const [route = "", requirement = "", token = "", page = "", octokit = ""] =
    row.split("|").map((column) => column.trim());
  const [method = "", template = ""] = route.split(" ");
  const [path = "", anchor = ""] = page.split("#");
  return {
    method,
    template,
    alternatives: parseRequirement(requirement),
    documentation: `https://docs.github.com/en/rest/${path}?apiVersion=2026-03-10#${anchor}`,
    token: token as TokenKind,
    octokit: octokit === "" ? [] : octokit.split(","),
  };
}

// Rows are generated in canonical order and a test revalidates all of them, so
// this skips the strict header parser that untrusted input goes through.
function parseRequirement(requirement: string): PermissionDNF | null {
  if (requirement === "unpublished") {
    return null;
  }
  if (requirement === "none") {
    return [[]];
  }
  return requirement.split(";").map(
    (conjunction): PermissionConjunction =>
      conjunction.split(",").map((term) => {
        const [permission = "", level = ""] = term.split("=");
        return { permission, level: level as PermissionLevel };
      }),
  );
}
