import { GITHUB_EVENT_REQUIREMENTS } from "../evidence/entries.js";
import {
  assignmentSatisfiesTerm,
  callsFor,
  comparePermissionLevels,
  conditionalTerms,
} from "../permissions/canonical.js";
import { solvePermissionContract } from "../permissions/solver.js";
import type {
  PermissionAssignment,
  PermissionDNF,
  PermissionLevel,
} from "../permissions/types.js";
import {
  combineEffectivePermissions,
  MANDATORY_INSTALLATION_PERMISSIONS,
} from "../proof/permission-baseline.js";
import { compareAscii } from "../deterministic.js";
import type { GrantedAccess } from "./granted-access.js";
import { manualKeepPermissions } from "./manual-keeps.js";
import type { GrantTraceContract } from "./schema.js";

export type AuditVerdict = "excess" | "kept" | "missing" | "needed" | "unused";

export type AuditFinding = {
  permission: string;
  verdict: AuditVerdict;
  granted: PermissionLevel | null;
  needed: PermissionLevel | null;
  /** Routes and `event: <name>` subscriptions that call for the permission. */
  sources: string[];
  /** Requests that need it only sometimes, such as a push to a workflow file. */
  sometimes: string[];
};

export type Audit = {
  findings: AuditFinding[];
  /** Subscribed events that are missing from GitHub's documentation. */
  unknownEvents: string[];
  /** The least access covering everything the contract and the events need. */
  needed: PermissionAssignment;
};

/**
 * `single_file` stands in for `contents` on the one path an App registers.
 * Recordings never store paths, so an App that holds it gets the benefit of
 * the doubt.
 */
const CONTENTS_ROUTE = "/repos/{owner}/{repo}/contents/{path}";

export type AuditedContract = {
  routes: ReadonlyArray<
    Pick<GrantTraceContract["routes"][number], "alternatives"> & {
      method: string;
      template: string;
    }
  >;
  manualKeeps: GrantTraceContract["manualKeeps"];
};

type Demand = { source: string; alternatives: PermissionDNF };

/**
 * Compares what an App is granted with what its contract and its webhook
 * subscriptions need. Where a route accepts one of several permissions, the
 * choice that adds the least to what the App has wins, so an audit never asks
 * it to swap.
 */
export function auditGrantedAccess(
  contract: AuditedContract,
  access: GrantedAccess,
): Audit {
  const granted = combineEffectivePermissions(access.permissions);
  const keeps = manualKeepPermissions(contract);
  const demands: Demand[] = [
    ...contract.routes.map(({ method, template, alternatives }) => ({
      source: `${method} ${template}`,
      alternatives:
        template === CONTENTS_ROUTE && granted["single_file"] !== undefined
          ? [
              ...alternatives,
              [
                {
                  permission: "single_file",
                  level: method === "GET" ? ("read" as const) : ("write" as const),
                },
              ],
            ]
          : alternatives,
    })),
    ...access.events.flatMap((event) => {
      const alternatives = GITHUB_EVENT_REQUIREMENTS.get(event);
      return alternatives === undefined
        ? []
        : [{ source: `event: ${event}`, alternatives }];
    }),
  ];

  const { frontier, selected } = solvePermissionContract(demands, {
    baseline: MANDATORY_INSTALLATION_PERMISSIONS,
  });
  const needed = frontier.reduce(
    (closest, candidate) =>
      countMissing(candidate, granted) < countMissing(closest, granted)
        ? candidate
        : closest,
    selected,
  );

  const findings = [
    ...new Set([...Object.keys(granted), ...Object.keys(needed)]),
  ]
    .filter((permission) => MANDATORY_INSTALLATION_PERMISSIONS[permission] === undefined)
    .sort(compareAscii)
    .map((permission): AuditFinding => {
      const grantedLevel = granted[permission] ?? null;
      const neededLevel = needed[permission] ?? null;
      return {
        permission,
        verdict: verdict(grantedLevel, neededLevel, keeps[permission]),
        granted: grantedLevel,
        needed: neededLevel,
        sources:
          neededLevel === null
            ? []
            : demands
                .filter(({ alternatives }) =>
                  callsFor(
                    alternatives,
                    { permission, level: neededLevel },
                    combineEffectivePermissions(needed),
                  ),
                )
                .map(({ source }) => source),
        sometimes: demands
          .filter(({ alternatives }) =>
            conditionalTerms(alternatives).some(
              (term) =>
                term.permission === permission &&
                !assignmentSatisfiesTerm(needed, term),
            ),
          )
          .map(({ source }) => source),
      };
    });

  return {
    findings,
    unknownEvents: access.events.filter(
      (event) => !GITHUB_EVENT_REQUIREMENTS.has(event),
    ),
    needed,
  };
}

function countMissing(
  needed: PermissionAssignment,
  granted: PermissionAssignment,
): number {
  return Object.entries(needed).filter(
    ([permission, level]) =>
      !assignmentSatisfiesTerm(granted, { permission, level }),
  ).length;
}

function verdict(
  granted: PermissionLevel | null,
  needed: PermissionLevel | null,
  kept: PermissionLevel | undefined,
): AuditVerdict {
  if (granted === null) {
    return "missing";
  }
  if (needed !== null && comparePermissionLevels(granted, needed) < 0) {
    return "missing";
  }
  if (needed === granted) {
    return "needed";
  }
  if (kept !== undefined && comparePermissionLevels(granted, kept) <= 0) {
    return "kept";
  }
  return needed === null ? "unused" : "excess";
}
