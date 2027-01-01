import fc from "fast-check";
import { describe, expect, it } from "vitest";

import { GITHUB_REST_CATALOG_ENTRIES } from "../../src/evidence/entries.js";
import {
  assignmentSatisfiesDNF,
  LEVEL_RANK,
} from "../../src/permissions/canonical.js";
import {
  assignmentDominates,
  solvePermissionContract,
} from "../../src/permissions/solver.js";
import type {
  PermissionAssignment,
  PermissionDNF,
  PermissionLevel,
} from "../../src/permissions/types.js";

const baseline: PermissionAssignment = { metadata: "read" };
const requirements = GITHUB_REST_CATALOG_ENTRIES.flatMap(({ alternatives }) =>
  alternatives === null ? [] : [{ alternatives }],
);
// Most routes need one permission. Real choices are what stress the solver.
const choices = requirements.filter(({ alternatives }) => alternatives.length > 1);
const subsetArbitrary = fc
  .tuple(
    fc.subarray(requirements, { maxLength: 40 }),
    fc.subarray(choices, { maxLength: 12 }),
  )
  .map(([any, hard]) => [...any, ...hard]);

describe("solving real GitHub routes", () => {
  it("returns only sufficient, irreducible and incomparable assignments", () => {
    fc.assert(
      fc.property(subsetArbitrary, (subset) => {
        const { frontier, selected } = solvePermissionContract(subset, { baseline });
        expect(selected).toEqual(frontier[0]);

        for (const assignment of frontier) {
          expect(satisfiesAll(assignment, subset)).toBe(true);
          for (const permission of Object.keys(assignment)) {
            expect(satisfiesAll(weaken(assignment, permission), subset)).toBe(false);
          }
          expect(
            frontier.some((other) => assignmentDominates(other, assignment)),
          ).toBe(false);
        }
      }),
      { numRuns: 300, seed: 20_270_101 },
    );
  });

  it("does not depend on the order requests arrive in", () => {
    fc.assert(
      fc.property(
        subsetArbitrary.chain((subset) =>
          fc.tuple(
            fc.constant(subset),
            fc.shuffledSubarray(subset, {
              minLength: subset.length,
              maxLength: subset.length,
            }),
          ),
        ),
        ([subset, shuffled]) => {
          expect(solvePermissionContract(shuffled, { baseline })).toEqual(
            solvePermissionContract(subset, { baseline }),
          );
        },
      ),
      { numRuns: 200, seed: 20_270_102 },
    );
  });

  it("solves every documented route at once", () => {
    const { frontier } = solvePermissionContract(requirements, { baseline });
    for (const assignment of frontier) {
      expect(satisfiesAll(assignment, requirements)).toBe(true);
    }
  });
});

function satisfiesAll(
  assignment: PermissionAssignment,
  subset: ReadonlyArray<{ alternatives: PermissionDNF }>,
): boolean {
  return subset.every(({ alternatives }) =>
    assignmentSatisfiesDNF({ ...baseline, ...assignment }, alternatives),
  );
}

function weaken(
  assignment: PermissionAssignment,
  permission: string,
): PermissionAssignment {
  const { [permission]: level = "read", ...rest } = assignment;
  const weaker = (Object.keys(LEVEL_RANK) as PermissionLevel[]).find(
    (candidate) => LEVEL_RANK[candidate] === LEVEL_RANK[level] - 1,
  );
  return weaker === undefined ? rest : { ...rest, [permission]: weaker };
}
