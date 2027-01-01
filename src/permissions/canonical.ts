import { PermissionDNFSchema } from "./schema.js";
import { compareAscii } from "../deterministic.js";
import type {
  PermissionAssignment,
  PermissionConjunction,
  PermissionDNF,
  PermissionLevel,
  PermissionTerm,
} from "./types.js";

export const LEVEL_RANK: Readonly<Record<PermissionLevel, number>> = {
  read: 1,
  write: 2,
  admin: 3,
};

export class PermissionModelError extends Error {
  public constructor(message: string) {
    super(message);
    this.name = "PermissionModelError";
  }
}

export function comparePermissionLevels(
  left: PermissionLevel,
  right: PermissionLevel,
): number {
  return LEVEL_RANK[left] - LEVEL_RANK[right];
}

export function maxPermissionLevel(
  left: PermissionLevel,
  right: PermissionLevel,
): PermissionLevel {
  return comparePermissionLevels(left, right) >= 0 ? left : right;
}

export function canonicalTermKey(term: PermissionTerm): string {
  return `${term.permission}=${term.level}`;
}

export function canonicalizeConjunction(
  conjunction: PermissionConjunction,
): PermissionConjunction {
  const byPermission = new Map<string, PermissionLevel>();

  for (const term of conjunction) {
    const previous = byPermission.get(term.permission);
    if (previous !== undefined && previous !== term.level) {
      throw new PermissionModelError(
        "A conjunction repeats one permission with conflicting levels.",
      );
    }
    byPermission.set(term.permission, term.level);
  }

  return [...byPermission.entries()]
    .map(([permission, level]) => ({ permission, level }))
    .sort((left, right) =>
      compareAscii(canonicalTermKey(left), canonicalTermKey(right)),
    );
}

export function canonicalConjunctionKey(
  conjunction: PermissionConjunction,
): string {
  return canonicalizeConjunction(conjunction).map(canonicalTermKey).join(",");
}

export function canonicalizeDNF(input: unknown): PermissionDNF {
  const parsed = PermissionDNFSchema.parse(input);
  const alternatives = new Map<string, PermissionConjunction>();

  for (const conjunction of parsed) {
    const canonical = canonicalizeConjunction(conjunction);
    alternatives.set(canonical.map(canonicalTermKey).join(","), canonical);
  }

  return [...alternatives.entries()]
    .sort(([left], [right]) => compareAscii(left, right))
    .map(([, conjunction]) => conjunction);
}

export function canonicalDNFKey(dnf: PermissionDNF): string {
  return canonicalizeDNF(dnf).map(canonicalConjunctionKey).join(";");
}

export function assignmentKey(assignment: PermissionAssignment): string {
  return Object.entries(assignment)
    .sort(([left], [right]) => compareAscii(left, right))
    .map(([permission, level]) => `${permission}=${level}`)
    .join(",");
}

export function canonicalizeAssignment(
  assignment: PermissionAssignment,
): PermissionAssignment {
  return Object.fromEntries(
    Object.entries(assignment).sort(([left], [right]) =>
      compareAscii(left, right),
    ),
  ) as PermissionAssignment;
}

export function assignmentSatisfiesTerm(
  assignment: PermissionAssignment,
  term: PermissionTerm,
): boolean {
  const granted = assignment[term.permission];
  return (
    granted !== undefined && comparePermissionLevels(granted, term.level) >= 0
  );
}

export function assignmentSatisfiesDNF(
  assignment: PermissionAssignment,
  dnf: PermissionDNF,
): boolean {
  return dnf.some((conjunction) =>
    conjunction.every((term) => assignmentSatisfiesTerm(assignment, term)),
  );
}

/** Whether `dnf`, the way `assignment` satisfies it, needs exactly `term`. */
export function callsFor(
  dnf: PermissionDNF,
  term: PermissionTerm,
  assignment: PermissionAssignment,
): boolean {
  return dnf.some(
    (conjunction) =>
      conjunction.every((other) => assignmentSatisfiesTerm(assignment, other)) &&
      conjunction.some(
        ({ permission, level }) =>
          permission === term.permission && level === term.level,
      ),
  );
}

/**
 * Reduces a requirement to what still has to be granted on top of `granted`:
 * satisfied terms disappear, and so does any alternative that demands at least
 * as much as another one.
 */
export function simplifyDNF(
  dnf: PermissionDNF,
  granted: PermissionAssignment = {},
): PermissionDNF {
  const remaining = canonicalizeDNF(
    dnf.map((conjunction) =>
      conjunction.filter((term) => !assignmentSatisfiesTerm(granted, term)),
    ),
  );
  return remaining.filter(
    (candidate) =>
      !remaining.some(
        (other) => other !== candidate && conjunctionImplies(candidate, other),
      ),
  );
}

/**
 * GitHub documents some requirements as "contents, or contents and workflows".
 * The first is enough in general and the second applies to some requests, here
 * those that touch workflow files. Returns the terms only such requests need.
 */
export function conditionalTerms(dnf: PermissionDNF): PermissionTerm[] {
  const terms = new Map<string, PermissionTerm>();
  for (const candidate of dnf) {
    for (const base of dnf) {
      if (base === candidate || !conjunctionImplies(candidate, base)) {
        continue;
      }
      const granted = toAssignment(base);
      for (const term of candidate) {
        if (!assignmentSatisfiesTerm(granted, term)) {
          terms.set(canonicalTermKey(term), term);
        }
      }
    }
  }
  return [...terms.values()].sort((left, right) =>
    compareAscii(canonicalTermKey(left), canonicalTermKey(right)),
  );
}

export function conjunctionImplies(
  stronger: PermissionConjunction,
  weaker: PermissionConjunction,
): boolean {
  const granted = toAssignment(stronger);
  return weaker.every((term) => assignmentSatisfiesTerm(granted, term));
}

export function toAssignment(
  conjunction: PermissionConjunction,
): PermissionAssignment {
  return Object.fromEntries(
    conjunction.map((term) => [term.permission, term.level]),
  );
}
