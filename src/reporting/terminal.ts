import {
  assignmentSatisfiesTerm,
  callsFor,
  conditionalTerms,
  simplifyDNF,
} from "../permissions/canonical.js";
import type {
  PermissionAssignment,
  PermissionDNF,
  PermissionTerm,
} from "../permissions/types.js";
import type { GrantTraceContract } from "../contract/schema.js";
import type { ContractMigration } from "../contract/serialize.js";
import type { ContractDiff, PermissionChange } from "../contract/diff.js";
import { combineEffectivePermissions } from "../proof/permission-baseline.js";
import { GITHUB_REST_CATALOG_ENTRIES } from "../evidence/entries.js";

const COVERAGE = [
  "Covers only the GitHub REST requests these scenarios made.",
  "metadata: read comes with every GitHub App and is not listed.",
];

type Route = { method: string; template: string };
type Unknown = GrantTraceContract["unknowns"][number];

export function renderAnalysisReport(
  contract: GrantTraceContract,
  observationCount: number,
  options: { includeRoutes?: boolean } = {},
): string {
  return page(
    contract.unknowns.length > 0
      ? "GrantTrace analysis blocked"
      : "GrantTrace analysis complete",
    [
      `Scenarios  ${contract.scenarios.map(({ name }) => name).join(", ")}`,
      `Requests   ${observationCount}`,
    ],
    section("Permissions", permissionLines(contract.selectedPermissions)),
    conditionalSection(contract),
    unknownSection(contract.unknowns),
    options.includeRoutes
      ? section("Routes", routeTable(contract.routes, routeNeeds))
      : [],
    options.includeRoutes
      ? [
          "This recording only. The accepted contract and its manual keeps are not",
          "included.",
        ]
      : [],
    COVERAGE,
  );
}

export function renderCheckSuccess(
  contract: GrantTraceContract,
  options: { provenanceMoved?: boolean } = {},
): string {
  return page(
    "GrantTrace check passed",
    [
      `Scenarios  ${contract.scenarios.map(({ name }) => name).join(", ") || "(none)"}`,
      `Routes     ${contract.routes.length}`,
    ],
    section("Permissions", permissionLines(contract.selectedPermissions)),
    conditionalSection(contract),
    manualKeepSection(contract),
    unknownSection(contract.unknowns, "Accepted blind spots"),
    options.provenanceMoved
      ? [
          "GrantTrace or its catalog was updated since this contract was accepted.",
          "Routes, requirements and permissions are unchanged. To record the new",
          "versions, run granttrace check --accept.",
        ]
      : [],
    coverage(contract),
  );
}

export function renderAccepted(
  contract: GrantTraceContract,
  options: { removedKeeps?: string[] } = {},
): string {
  return page(
    "GrantTrace contract accepted",
    section("Permissions", permissionLines(contract.selectedPermissions)),
    section(
      "Manual keeps removed because access is now observed",
      (options.removedKeeps ?? []).map((permission) => `- ${permission}`),
    ),
    conditionalSection(contract),
    manualKeepSection(contract),
    unknownSection(contract.unknowns, "Accepted blind spots"),
    section("Next", ["Commit granttrace.lock.json."]),
  );
}

export function renderContractDiff(
  diff: ContractDiff,
  next: GrantTraceContract,
  options: {
    migrations?: ContractMigration[];
    nextAction?: "prompt" | "noninteractive" | "standalone";
    /** Unknowns nobody has accepted yet. Any of them blocks the contract. */
    newUnknowns?: Unknown[];
  } = {},
): string {
  const newUnknowns = options.newUnknowns ?? [];
  const blocked = newUnknowns.length > 0;
  // Routes that already appear under a permission are not repeated.
  const shown = new Set(
    [...diff.additions, ...diff.escalations, ...diff.reductions].flatMap(
      (change) => routesBehind(change, next).map(route),
    ),
  );
  return page(
    blocked
      ? "GrantTrace check blocked"
      : "GrantTrace contract review required",
    section("Permissions", [
      ...diff.additions.flatMap((change) => permissionChange("+", change, next)),
      ...diff.escalations.flatMap((change) => permissionChange("~", change, next)),
      ...diff.reductions.flatMap((change) => permissionChange("~", change, next)),
      ...diff.removals.flatMap((change) => permissionChange("-", change, next)),
    ]),
    section("Scenarios", [
      ...diff.scenarioAdditions.map((name) => `+ ${name}`),
      ...diff.scenarioRemovals.map((name) => `- ${name}`),
    ]),
    section(shown.size === 0 ? "Routes" : "Other routes", [
      ...routeTable(
        diff.routeAdditions.filter((change) => !shown.has(route(change))),
      ).map((line) => `+ ${line}`),
      ...routeTable(diff.routeRemovals).map((line) => `- ${line}`),
    ]),
    section("Scenario coverage", [
      ...diff.attributionAdditions.map(
        (change) => `+ ${change.scenario}  ${route(change)}`,
      ),
      ...diff.attributionRemovals.map(
        (change) => `- ${change.scenario}  ${route(change)}`,
      ),
    ]),
    section("Evidence", [
      ...diff.routeRequirementChanges.map(
        (change) =>
          `~ ${route(change)}  ${[
            change.alternativesChanged ? "requirement" : null,
            change.evidenceChanged ? "source" : null,
          ]
            .filter((part) => part !== null)
            .join(" and ")} changed`,
      ),
      ...diff.scenarioEvidenceChanges.map(
        (change) =>
          `~ ${change.scenario}  ${route(change)}  ${evidenceList(change.from)} -> ${evidenceList(change.to)}`,
      ),
    ]),
    section("Manual keeps (your decision, not observed)", [
      ...diff.manualKeepAdditions.map(
        (keep) => `+ ${keep.permission}: ${keep.level}  ${keep.reason}`,
      ),
      ...diff.manualKeepChanges.map(
        (keep) =>
          `~ ${keep.permission}: ${keep.from.level} -> ${keep.to.level}  ${keep.to.reason}`,
      ),
      ...diff.manualKeepRemovals.map(
        (keep) => `- ${keep.permission}: ${keep.level}`,
      ),
    ]),
    section("Contract file", [
      ...(options.migrations ?? []).map(migrationLabel),
      ...(diff.toolVersionChanged ? ["~ GrantTrace version"] : []),
      ...(diff.apiVersionChanged ? ["~ GitHub REST API version"] : []),
      ...(diff.catalogChanged
        ? [`~ permission catalog ${next.catalog.version}`]
        : []),
    ]),
    conditionalSection(next),
    unknownSection(newUnknowns),
    section(
      "Blind spots resolved",
      diff.unknownRemovals.map((unknown) => `- ${unknownLine(unknown)}`),
    ),
    section("Next", [
      ...(newUnknowns.some(({ finding }) => finding === "unresolved_route")
        ? [
            "To see which path matched no route, record with --show-unknown.",
          ]
        : []),
      ...nextSteps(blocked, options.nextAction ?? "standalone"),
    ]),
    coverage(next),
  );
}

/** Octokit calls to a host that stands in for GitHub, which are easy to miss. */
export function skippedHostLines(host: string | null): string[] {
  return host === null
    ? []
    : [
        `~ Octokit called ${host}.`,
        "If it stands in for GitHub in your tests, record again with:",
        `granttrace record --api-url ${host} ...`,
      ];
}

export function renderInstrumentationError(skippedHost: string | null): string {
  if (skippedHost !== null) {
    return page(
      "GrantTrace record failed",
      ["The command finished, but it made no request to api.github.com."],
      section("Not recorded", skippedHostLines(skippedHost)),
    );
  }
  return page(
    "GrantTrace record failed",
    ["The command finished, but it made no GitHub REST request."],
    section("Next", [
      "Check that the command reaches code that calls api.github.com.",
      "Only Node.js processes are observed: fetch, Octokit, node:http and the",
      "clients built on them. Mocks made with nock or msw work. A fetch your test",
      "replaced is seen only when Octokit calls it. A mocked Octokit object sends",
      "nothing at all.",
    ]),
  );
}

/** Why GrantTrace cannot say which permission a request needed. */
export function unknownReason(unknown: Pick<Unknown, "finding" | "method" | "template">): string {
  switch (unknown.finding) {
    case "graphql":
      return "GitHub publishes no permissions for GraphQL queries";
    case "missing_evidence":
      return GITHUB_REST_CATALOG_ENTRIES.some(
        (entry) =>
          entry.token === "unsupported" &&
          entry.method === unknown.method &&
          entry.template === unknown.template,
      )
        ? "GitHub accepts no App token for this route"
        : "GitHub publishes no permissions for this route";
    case "unresolved_route":
      return "not a documented GitHub REST route";
    case "malformed_header":
      return "GitHub's permission header could not be read";
    case "evidence_contradiction":
      return "GitHub's response disagrees with its documentation";
    case "unsupported_api":
      return "sent with an API version GrantTrace has no data for";
  }
}

export function page(title: string, ...blocks: string[][]): string {
  return [title, ...blocks.filter((block) => block.length > 0).map((block) => block.join("\n"))]
    .join("\n\n")
    .concat("\n");
}

export function section(heading: string, lines: string[]): string[] {
  return lines.length === 0
    ? []
    : [heading, ...lines.map((line) => `  ${line}`)];
}

function permissionLines(assignment: PermissionAssignment): string[] {
  const permissions = Object.entries(assignment);
  return permissions.length === 0
    ? ["(none)"]
    : permissions.map(([permission, level]) => `${permission}: ${level}`);
}

function permissionChange(
  sign: "+" | "-" | "~",
  change: PermissionChange,
  next: GrantTraceContract,
): string[] {
  const { permission, from, to } = change;
  if (to === null) {
    return [`${sign} ${permission}: ${from}  no longer observed`];
  }
  return [
    `${sign} ${permission}: ${from === null ? to : `${from} -> ${to}`}`,
    ...routeTable(routesBehind(change, next), ({ evidence }) =>
      evidence.includes("runtime_header") ? "confirmed by GitHub's response" : "",
    ).map((line) => `    ${line}`),
  ];
}

/** Routes that need the new level itself. A read never explains a write. */
export function routesBehind(
  { permission, to }: PermissionChange,
  { routes, selectedPermissions }: GrantTraceContract,
) {
  const effective = combineEffectivePermissions(selectedPermissions);
  return to === null
    ? []
    : routes.filter(({ alternatives }) =>
        callsFor(alternatives, { permission, level: to }, effective),
      );
}

function routeTable<T extends Route>(
  routes: readonly T[],
  note: (item: T) => string = () => "",
): string[] {
  const methodWidth = Math.max(0, ...routes.map(({ method }) => method.length));
  const templateWidth = Math.max(
    0,
    ...routes.map(({ template }) => template.length),
  );
  return routes.map((item) =>
    [
      item.method.padEnd(methodWidth),
      item.template.padEnd(templateWidth),
      "",
      note(item),
    ]
      .join(" ")
      .trimEnd(),
  );
}

function routeNeeds(item: GrantTraceContract["routes"][number]): string {
  return formatRequirement(item.alternatives);
}

/** `issues: write or pull_requests: write` */
export function formatRequirement(alternatives: PermissionDNF): string {
  const required = simplifyDNF(alternatives)
    .map((conjunction) =>
      conjunction.length === 0
        ? "no permission"
        : conjunction.map(formatTerm).join(" and "),
    )
    .join(" or ");
  const sometimes = conditionalTerms(alternatives).map(formatTerm);
  return sometimes.length === 0
    ? required
    : `${required}, and for some requests ${sometimes.join(" and ")}`;
}

function formatTerm({ permission, level }: PermissionTerm): string {
  return `${permission}: ${level}`;
}

function conditionalSection(contract: GrantTraceContract): string[] {
  return section(
    "Needed by some requests only (not selected)",
    contract.routes.flatMap((item) =>
      conditionalTerms(item.alternatives)
        .filter(
          (term) => !assignmentSatisfiesTerm(contract.selectedPermissions, term),
        )
        .map((term) => `${term.permission}: ${term.level}  ${route(item)}`),
    ),
  );
}

function manualKeepSection(contract: GrantTraceContract): string[] {
  return section(
    "Manual keeps",
    Object.entries(contract.manualKeeps).map(
      ([permission, keep]) => `${permission}: ${keep.level}  ${keep.reason}`,
    ),
  );
}

export function unknownSection(
  unknowns: readonly Unknown[],
  heading = "Not accounted for",
): string[] {
  return section(heading, unknowns.map(unknownLine));
}

function unknownLine(unknown: Unknown): string {
  const target =
    unknown.template ??
    (unknown.finding === "graphql" ? "/graphql" : "(unknown route)");
  return `${unknown.scenario}  ${unknown.method} ${target}  ${unknownReason(unknown)}`;
}

function nextSteps(
  blocked: boolean,
  action: "prompt" | "noninteractive" | "standalone",
): string[] {
  if (blocked) {
    return [
      "The permissions above may be incomplete. Retire or fix the scenario, or",
      "accept the contract with these blind spots on record:",
      "granttrace check --accept --allow-unknown",
    ];
  }
  switch (action) {
    case "prompt":
      return ["Accept only if every change above is intentional."];
    case "noninteractive":
      return [
        "Not accepted, because this terminal is not interactive. Review locally:",
        "granttrace check --accept",
      ];
    case "standalone":
      return ["If every change is intentional:", "granttrace check --accept"];
  }
}

function coverage(contract: GrantTraceContract): string[] {
  return contract.scenarios.length === 0
    ? ["No scenario is recorded, so this contract makes no claim."]
    : COVERAGE;
}

function migrationLabel(migration: ContractMigration): string {
  switch (migration) {
    case "schema_v1_to_v3":
      return "~ schema v1 -> v3";
    case "schema_v2_to_v3":
    case "legacy_schema_v2_to_v3":
      return "~ schema v2 -> v3";
  }
}

function evidenceList(evidence: readonly string[]): string {
  return (
    evidence
      .map((source) =>
        source === "runtime_header" ? "GitHub's response" : "catalog",
      )
      .join(" + ") || "none"
  );
}

function route({ method, template }: Route): string {
  return `${method} ${template}`;
}
