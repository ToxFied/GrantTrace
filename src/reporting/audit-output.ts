import type { Audit, AuditFinding, AuditVerdict } from "../contract/audit.js";
import type { GrantTraceContract } from "../contract/schema.js";
import { page, section, unknownSection } from "./terminal.js";

const ORDER: readonly AuditVerdict[] = [
  "missing",
  "excess",
  "unused",
  "kept",
  "needed",
];
const MAX_SOURCES = 3;

export function auditMatches(audit: Audit): boolean {
  return audit.findings.every(
    ({ verdict }) => verdict === "needed" || verdict === "kept",
  );
}

export function renderAudit(
  audit: Audit,
  contract: GrantTraceContract,
): string {
  const findings = ORDER.flatMap((verdict) =>
    audit.findings.filter((finding) => finding.verdict === verdict),
  );
  const width = Math.max(
    0,
    ...findings.map((finding) => grantLabel(finding).length),
  );
  return page(
    auditMatches(audit)
      ? "GrantTrace audit passed"
      : "GrantTrace audit: changes required",
    section(
      "Granted permissions",
      findings.flatMap((finding) => [
        `${sign(finding.verdict)} ${grantLabel(finding).padEnd(width)}  ${advice(finding, contract)}`.trimEnd(),
        ...listed(finding.sources),
        ...finding.sometimes.map(
          (source) => `    sometimes needed by ${source}`,
        ),
      ]),
    ),
    section(
      "Events GitHub does not document",
      audit.unknownEvents.map((event) => event),
    ),
    unknownSection(
      contract.unknowns,
      "Not accounted for, so an unused permission may still be needed",
    ),
    [
      `Based on ${contract.scenarios.length} recorded scenario${
        contract.scenarios.length === 1 ? "" : "s"
      } and the events this App subscribes to.`,
      "Code that no scenario runs can need more.",
    ],
  );
}

function listed(sources: readonly string[]): string[] {
  const shown = sources.slice(0, MAX_SOURCES).map((source) => `    ${source}`);
  return sources.length > MAX_SOURCES
    ? [...shown, `    and ${sources.length - MAX_SOURCES} more`]
    : shown;
}

function sign(verdict: AuditVerdict): string {
  switch (verdict) {
    case "missing":
      return "+";
    case "excess":
      return "~";
    case "unused":
      return "-";
    case "kept":
    case "needed":
      return " ";
  }
}

function grantLabel({ permission, granted, needed, verdict }: AuditFinding) {
  if (verdict === "excess" || (verdict === "missing" && granted !== null)) {
    return `${permission}: ${granted} -> ${needed}`;
  }
  return `${permission}: ${granted ?? needed}`;
}

function advice(
  { permission, verdict }: AuditFinding,
  contract: GrantTraceContract,
): string {
  switch (verdict) {
    case "missing":
      return "not granted";
    case "excess":
      return "more than needed";
    case "unused":
      return "nothing recorded needs it";
    case "kept":
      return `kept: ${contract.manualKeeps[permission]?.reason ?? ""}`;
    case "needed":
      return "";
  }
}
