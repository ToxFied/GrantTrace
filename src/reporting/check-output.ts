import type { ContractDiff, PermissionChange } from "../contract/diff.js";
import type { GrantTraceContract } from "../contract/schema.js";
import type { ObservationFinding } from "../contract/observation.js";
import type { ExitCodeValue } from "../cli/exit-codes.js";
import type { PermissionLevel } from "../permissions/types.js";
import { githubPermissionCatalog } from "../evidence/catalog.js";
import { MANDATORY_INSTALLATION_PERMISSIONS } from "../proof/permission-baseline.js";
import type { ContractMigration } from "../contract/serialize.js";
import { routesBehind, unknownReason } from "./terminal.js";

export type CheckStatus =
  | "accepted"
  | "acceptance_refused"
  | "analysis_failed"
  | "evidence_blocked"
  | "no_observations"
  | "passed"
  | "review_required";

export type CheckReason =
  | "ci_accept_forbidden"
  | "invalid_artifact"
  | "operation_locked"
  | "operation_lock_cleanup_failed"
  | "summary_unavailable"
  | null;

export type CheckReportInput = {
  status: CheckStatus;
  exitCode: ExitCodeValue;
  reason?: CheckReason;
  contract?: GrantTraceContract;
  diff?: ContractDiff;
  migrations?: ContractMigration[];
};

type SafePermissionChange = {
  permission: string;
  from: PermissionLevel | null;
  to: PermissionLevel | null;
  /** Routes that need the new level. Empty when the permission is gone. */
  neededBy: SafeRouteChange[];
};

type SafeRouteChange = {
  method: string;
  template: string | null;
};

export type CheckReport = {
  schemaVersion: 1;
  status: CheckStatus;
  exitCode: ExitCodeValue;
  reason: CheckReason;
  summary: {
    scenarios: number;
    routes: number;
    observedPermissions: number;
    manualKeeps: number;
    findings: number;
  } | null;
  observedPermissions: Array<{
    permission: string;
    level: PermissionLevel;
  }>;
  manualKeeps: Array<{
    permission: string;
    level: PermissionLevel;
  }>;
  mandatoryPermissions: Array<{
    permission: string;
    level: PermissionLevel;
  }>;
  changes: {
    permissionAdditions: SafePermissionChange[];
    permissionEscalations: SafePermissionChange[];
    permissionRemovals: SafePermissionChange[];
    permissionReductions: SafePermissionChange[];
    scenarioAdditions: number;
    scenarioRemovals: number;
    routeAdditions: SafeRouteChange[];
    routeRemovals: SafeRouteChange[];
    attributionAdditions: number;
    attributionRemovals: number;
    scenarioEvidenceChanges: number;
    routeRequirementChanges: Array<
      SafeRouteChange & {
        alternativesChanged: boolean;
        evidenceChanged: boolean;
      }
    >;
    manualKeepAdditions: Array<{
      permission: string;
      level: PermissionLevel;
    }>;
    manualKeepRemovals: Array<{
      permission: string;
      level: PermissionLevel;
    }>;
    manualKeepChanges: Array<{
      permission: string;
      from: PermissionLevel;
      to: PermissionLevel;
    }>;
    toolVersionChanged: boolean;
    apiVersionChanged: boolean;
    catalogChanged: boolean;
    contractEvidenceChanged: boolean;
  } | null;
  findings: Array<{
    finding: ObservationFinding;
    method: string;
    template: string | null;
  }>;
  migrations: ContractMigration[];
};

type ReportChanges = NonNullable<CheckReport["changes"]>;

export function createCheckReport(input: CheckReportInput): CheckReport {
  const contract = input.contract;
  const diff = input.diff;
  return {
    schemaVersion: 1,
    status: input.status,
    exitCode: input.exitCode,
    reason: input.reason ?? null,
    summary:
      contract === undefined
        ? null
        : {
            scenarios: contract.scenarios.length,
            routes: contract.routes.length,
            observedPermissions: Object.keys(contract.selectedPermissions).length,
            manualKeeps: Object.keys(contract.manualKeeps).length,
            findings: contract.unknowns.length,
          },
    observedPermissions:
      contract === undefined
        ? []
        : Object.entries(contract.selectedPermissions).map(
            ([permission, level]) => ({ permission, level }),
          ),
    manualKeeps:
      contract === undefined
        ? []
        : Object.entries(contract.manualKeeps).map(([permission, keep]) => ({
            permission,
            level: keep.level,
          })),
    mandatoryPermissions:
      contract === undefined
        ? []
        : Object.entries(MANDATORY_INSTALLATION_PERMISSIONS).map(
            ([permission, level]) => ({ permission, level }),
          ),
    changes:
      diff === undefined
        ? null
        : {
            permissionAdditions: safePermissionChanges(
              diff.additions,
              contract,
            ),
            permissionEscalations: safePermissionChanges(
              diff.escalations,
              contract,
            ),
            permissionRemovals: safePermissionChanges(
              diff.removals,
              contract,
            ),
            permissionReductions: safePermissionChanges(
              diff.reductions,
              contract,
            ),
            scenarioAdditions: diff.scenarioAdditions.length,
            scenarioRemovals: diff.scenarioRemovals.length,
            routeAdditions: diff.routeAdditions.map(safeRouteChange),
            routeRemovals: diff.routeRemovals.map(safeRouteChange),
            attributionAdditions: diff.attributionAdditions.length,
            attributionRemovals: diff.attributionRemovals.length,
            scenarioEvidenceChanges: diff.scenarioEvidenceChanges.length,
            routeRequirementChanges: diff.routeRequirementChanges.map(
              (change) => ({
                ...safeRouteChange(change),
                alternativesChanged: change.alternativesChanged,
                evidenceChanged: change.evidenceChanged,
              }),
            ),
            manualKeepAdditions: diff.manualKeepAdditions.map((change) => ({
              permission: change.permission,
              level: change.level,
            })),
            manualKeepRemovals: diff.manualKeepRemovals.map((change) => ({
              permission: change.permission,
              level: change.level,
            })),
            manualKeepChanges: diff.manualKeepChanges.map((change) => ({
              permission: change.permission,
              from: change.from.level,
              to: change.to.level,
            })),
            toolVersionChanged: diff.toolVersionChanged,
            apiVersionChanged: diff.apiVersionChanged,
            catalogChanged: diff.catalogChanged,
            contractEvidenceChanged:
              diff.semanticChange && !hasNamedDiffChange(diff),
          },
    findings:
      contract?.unknowns.map((unknown) => ({
        finding: unknown.finding,
        method: unknown.method,
        template: safeRouteTemplate(unknown.method, unknown.template),
      })) ?? [],
    migrations: [...(input.migrations ?? [])],
  };
}

export function serializeCheckReport(input: CheckReportInput): string {
  return `${JSON.stringify(createCheckReport(input), null, 2)}\n`;
}

export function renderCheckMarkdown(input: CheckReportInput): string {
  const report = createCheckReport(input);
  const { changes } = report;
  return [
    [`## GrantTrace: ${statusLabel(report.status)}`],
    report.reason === null ? [] : [`${reasonLabel(report.reason)}.`],
    table(
      ["Permission", "Before", "Now", "Needed by"],
      changes === null ? [] : permissionChangeRows(changes),
    ),
    list("Other changes", changes === null ? [] : otherChanges(report, changes)),
    list(
      report.status === "evidence_blocked"
        ? "Not accounted for"
        : "Accepted blind spots",
      (input.contract?.unknowns ?? []).map(
        (unknown, index) =>
          `${unknown.finding === "graphql" ? code("POST /graphql") : routeCode(report.findings[index] ?? { method: unknown.method, template: null })}: ${unknownReason(unknown)}`,
      ),
    ),
    table(
      ["Permissions in this contract", "Access", "Source"],
      [
        ...permissionRows(report.observedPermissions, "used by the scenarios"),
        ...permissionRows(report.manualKeeps, "manual keep"),
        ...permissionRows(
          report.mandatoryPermissions,
          "comes with every GitHub App",
        ),
      ],
    ),
    report.summary === null
      ? []
      : [
          `Based on ${count(report.summary.routes, "route")} in ${count(report.summary.scenarios, "scenario")}.`,
        ],
    nextStep(report.status),
  ]
    .filter((block) => block.length > 0)
    .map((block) => block.join("\n"))
    .join("\n\n")
    .concat("\n");
}

function permissionChangeRows(changes: ReportChanges): string[][] {
  return [
    ...changes.permissionAdditions,
    ...changes.permissionEscalations,
    ...changes.permissionReductions,
    ...changes.permissionRemovals,
  ].map(({ permission, from, to, neededBy }) => [
    code(permission),
    from ?? "none",
    to === null ? "no longer used" : `**${to}**`,
    neededBy.map(routeCode).join("<br>"),
  ]);
}

function otherChanges(report: CheckReport, changes: ReportChanges): string[] {
  const explained = new Set(
    [
      ...changes.permissionAdditions,
      ...changes.permissionEscalations,
      ...changes.permissionReductions,
    ].flatMap(({ neededBy }) => neededBy.map(routeCode)),
  );
  const counts: Array<[number, string, string]> = [
    [changes.scenarioAdditions, "scenario", "added"],
    [changes.scenarioRemovals, "scenario", "removed"],
    [changes.attributionAdditions, "known route", "used by another scenario"],
    [changes.attributionRemovals, "known route", "used by one scenario fewer"],
    [changes.scenarioEvidenceChanges, "evidence source", "changed"],
  ];
  return [
    ...changes.routeAdditions
      .map(routeCode)
      .filter((route) => !explained.has(route))
      .map((route) => `New route ${route}`),
    ...changes.routeRemovals.map(
      (route) => `Route no longer used ${routeCode(route)}`,
    ),
    ...changes.routeRequirementChanges.map(
      (change) =>
        `${change.alternativesChanged ? "Requirement" : "Evidence"} changed for ${routeCode(change)}`,
    ),
    ...counts
      .filter(([amount]) => amount > 0)
      .map(([amount, noun, verb]) => `${count(amount, noun)} ${verb}`),
    ...changes.manualKeepAdditions.map(
      (keep) => `Manual keep added: ${code(`${keep.permission}: ${keep.level}`)}`,
    ),
    ...changes.manualKeepChanges.map(
      (keep) =>
        `Manual keep changed: ${code(`${keep.permission}: ${keep.from} -> ${keep.to}`)}`,
    ),
    ...changes.manualKeepRemovals.map(
      (keep) =>
        `Manual keep removed: ${code(`${keep.permission}: ${keep.level}`)}`,
    ),
    ...(changes.toolVersionChanged ? ["GrantTrace version"] : []),
    ...(changes.apiVersionChanged ? ["GitHub REST API version"] : []),
    ...(changes.catalogChanged ? ["Permission catalog version"] : []),
    ...(changes.contractEvidenceChanged ? ["Contract evidence"] : []),
    ...report.migrations.map(migrationLabel),
  ];
}

function permissionRows(
  permissions: CheckReport["observedPermissions"],
  source: string,
): string[][] {
  return permissions.map(({ permission, level }) => [
    code(permission),
    level,
    source,
  ]);
}

function table(headings: string[], rows: string[][]): string[] {
  return rows.length === 0
    ? []
    : [headings, headings.map(() => "---"), ...rows].map(
        (cells) => `| ${cells.join(" | ")} |`,
      );
}

function list(heading: string, items: string[]): string[] {
  return items.length === 0
    ? []
    : [`### ${heading}`, "", ...items.map((item) => `- ${item}`)];
}

function code(text: string): string {
  return `\`${text}\``;
}

function routeCode({ method, template }: SafeRouteChange): string {
  return template === null
    ? `${code(method)} on a route outside the catalog`
    : code(`${method} ${template}`);
}

function count(amount: number, noun: string): string {
  return `${amount} ${noun}${amount === 1 ? "" : "s"}`;
}

function nextStep(status: CheckStatus): string[] {
  switch (status) {
    case "review_required":
      return [
        "If every change is intentional, run `granttrace check --accept` locally and commit `granttrace.lock.json`.",
      ];
    case "evidence_blocked":
      return [
        "The permissions may be incomplete. Fix the scenario, or run `granttrace check --accept --allow-unknown` locally to keep these requests on record.",
      ];
    case "no_observations":
      return ["Record a scenario first with `granttrace record`."];
    default:
      return [];
  }
}

function safePermissionChanges(
  changes: PermissionChange[],
  contract: GrantTraceContract | undefined,
): SafePermissionChange[] {
  return changes.map((change) => ({
    permission: change.permission,
    from: change.from,
    to: change.to,
    neededBy:
      contract === undefined
        ? []
        : routesBehind(change, contract).map(safeRouteChange),
  }));
}

function safeRouteChange(change: {
  method: string;
  template: string;
}): SafeRouteChange {
  return {
    method: change.method,
    template: safeRouteTemplate(change.method, change.template),
  };
}

function safeRouteTemplate(
  method: string,
  template: string | null,
): string | null {
  return template !== null && githubPermissionCatalog.has({ method, template })
    ? template
    : null;
}

function hasNamedDiffChange(diff: ContractDiff): boolean {
  return (
    diff.additions.length > 0 ||
    diff.escalations.length > 0 ||
    diff.removals.length > 0 ||
    diff.reductions.length > 0 ||
    diff.scenarioAdditions.length > 0 ||
    diff.scenarioRemovals.length > 0 ||
    diff.routeAdditions.length > 0 ||
    diff.routeRemovals.length > 0 ||
    diff.attributionAdditions.length > 0 ||
    diff.attributionRemovals.length > 0 ||
    diff.scenarioEvidenceChanges.length > 0 ||
    diff.routeRequirementChanges.length > 0 ||
    diff.manualKeepAdditions.length > 0 ||
    diff.manualKeepRemovals.length > 0 ||
    diff.manualKeepChanges.length > 0 ||
    diff.unknownAdditions.length > 0 ||
    diff.unknownRemovals.length > 0 ||
    diff.toolVersionChanged ||
    diff.apiVersionChanged ||
    diff.catalogChanged
  );
}

function statusLabel(status: CheckStatus): string {
  switch (status) {
    case "accepted":
      return "contract accepted";
    case "acceptance_refused":
      return "acceptance refused";
    case "analysis_failed":
      return "check failed";
    case "evidence_blocked":
      return "check blocked";
    case "no_observations":
      return "nothing recorded";
    case "passed":
      return "check passed";
    case "review_required":
      return "review required";
  }
}

function reasonLabel(reason: Exclude<CheckReason, null>): string {
  switch (reason) {
    case "ci_accept_forbidden":
      return "Contract acceptance is disabled in CI";
    case "invalid_artifact":
      return "An observation or contract artifact is invalid";
    case "operation_locked":
      return "Another local operation is active";
    case "operation_lock_cleanup_failed":
      return "The local operation lock could not be released";
    case "summary_unavailable":
      return "The GitHub step summary file is unavailable or unsafe";
  }
}

function migrationLabel(migration: ContractMigration): string {
  return migration === "schema_v1_to_v3"
    ? "Contract file schema v1 to v3"
    : "Contract file schema v2 to v3";
}
