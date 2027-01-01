"use client";

import { useEffect, useMemo, useState } from "react";
import {
  auditGrantedAccess,
  type AuditFinding,
} from "../../src/contract/audit.js";
import { parseGrantedAccess } from "../../src/contract/granted-access.js";
import { GITHUB_REST_CATALOG_ENTRIES } from "../../src/evidence/entries.js";
import { findMentionedOperations } from "../../src/evidence/mentions.js";
import {
  assignmentKey,
  conditionalTerms,
  assignmentSatisfiesTerm,
} from "../../src/permissions/canonical.js";
import { solvePermissionContract } from "../../src/permissions/solver.js";
import type { PermissionAssignment } from "../../src/permissions/types.js";
import { RouteTable } from "../../src/routes/table.js";

const SAMPLE_CODE = `export default (app) => {
  app.on("issue_comment.created", async (context) => {
    const { data: config } = await context.octokit.rest.repos.getContent(
      context.repo({ path: ".github/triage.yml" }),
    );

    await context.octokit.rest.issues.addLabels(
      context.issue({ labels: config.labels }),
    );
    await context.octokit.rest.issues.createComment(
      context.issue({ body: "Thanks, triaged." }),
    );

    await fetch(
      \`https://api.github.com/repos/\${owner}/\${repo}/commits/\${ref}/check-runs\`,
    );
  });
};
`;
const SAMPLE_GRANTS = `default_events:
  - issue_comment
default_permissions:
  checks: write
  contents: write
  issues: write
  pull_requests: write
  metadata: read
`;
const BASELINE: PermissionAssignment = { metadata: "read" };
const MAX_SHARED_LENGTH = 6_000;
const routes = new RouteTable(GITHUB_REST_CATALOG_ENTRIES);

export function Playground() {
  const [code, setCode] = useState(SAMPLE_CODE);
  const [grants, setGrants] = useState(SAMPLE_GRANTS);
  const [choice, setChoice] = useState("");

  useEffect(() => {
    const shared = new URLSearchParams(window.location.hash.slice(1));
    const sharedCode = shared.get("code");
    if (sharedCode !== null) {
      setCode(sharedCode);
      setGrants(shared.get("granted") ?? "");
    }
  }, []);

  const needs = useMemo(() => analyze(code), [code]);
  const selected =
    needs.frontier.find((candidate) => assignmentKey(candidate) === choice) ??
    needs.frontier[0] ??
    {};
  const audit = useMemo(() => compare(needs, grants), [needs, grants]);

  return (
    <div className="grid border-y border-white/25 lg:grid-cols-2">
      <div className="flex flex-col lg:border-e lg:border-white/25">
        <Editor label="Your code" value={code} onChange={setCode} rows={19} />
        <div className="border-t border-white/25">
          <Editor
            label="What the App is granted"
            value={grants}
            onChange={setGrants}
            rows={9}
          />
        </div>
      </div>

      <div className="border-t border-white/25 py-4 font-mono text-[0.8125rem] leading-6 lg:border-t-0 lg:ps-8">
        <div aria-live="polite">
          {needs.frontier.length > 1 && (
            <fieldset className="pb-4">
              <legend className="pb-1 font-sans text-sm font-medium">
                Any of these is enough
              </legend>
              {needs.frontier.map((candidate) => {
                const key = assignmentKey(candidate);
                return (
                  <label key={key} className="flex cursor-pointer gap-2.5">
                    <input
                      type="radio"
                      name="frontier"
                      className="accent-white"
                      checked={key === assignmentKey(selected)}
                      onChange={() => setChoice(key)}
                    />
                    {format(candidate)}
                  </label>
                );
              })}
            </fieldset>
          )}

          <h2 className="pb-1 font-sans text-sm font-medium">Needed</h2>
          {Object.keys(selected).length === 0 && <p>nothing beyond metadata: read</p>}
          {Object.entries(selected).map(([permission, level]) => (
            <div key={permission} className="pb-2">
              <p className="text-base">
                {permission}: {level}
              </p>
              {needs.entries
                .filter(({ alternatives }) =>
                  alternatives.some((conjunction) =>
                    conjunction.some(
                      (term) =>
                        term.permission === permission &&
                        conjunction.every((other) =>
                          assignmentSatisfiesTerm({ ...BASELINE, ...selected }, other),
                        ),
                    ),
                  ),
                )
                .map((entry) => (
                  <a
                    key={`${entry.method} ${entry.template}`}
                    href={entry.documentation}
                    className="block break-words ps-4 text-white/70 hover:text-white hover:underline"
                  >
                    {entry.method} {entry.template}
                  </a>
                ))}
            </div>
          ))}

          {needs.sometimes.length > 0 && (
            <List heading="Needed by some requests only" lines={needs.sometimes} />
          )}
          {needs.unknown.length > 0 && (
            <List heading="No permission data from GitHub" lines={needs.unknown} />
          )}
          {needs.unsupported.length > 0 && (
            <List heading="GitHub Apps can't call these" lines={needs.unsupported} />
          )}

          {audit.kind === "error" && (
            <List heading="Granted" lines={[audit.message]} />
          )}
          {audit.kind === "findings" && (
            <div className="pt-2">
              <h2 className="pb-1 font-sans text-sm font-medium">
                Granted, compared
              </h2>
              {audit.findings.map((finding) => (
                <Finding key={finding.permission} finding={finding} />
              ))}
            </div>
          )}
        </div>

        <div className="flex gap-5 pt-5 font-sans text-sm">
          <CopyButton
            label="Copy permissions"
            text={() =>
              `default_permissions:\n${Object.entries({ ...selected, ...BASELINE })
                .map(([permission, level]) => `  ${permission}: ${level}\n`)
                .join("")}`
            }
          />
          {code.length + grants.length <= MAX_SHARED_LENGTH && (
            <CopyButton
              label="Copy link"
              text={() => {
                const url = new URL(window.location.href);
                url.hash = new URLSearchParams({ code, granted: grants }).toString();
                return url.href;
              }}
            />
          )}
        </div>
      </div>
    </div>
  );
}

function Editor({
  label,
  value,
  onChange,
  rows,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  rows: number;
}) {
  return (
    <label className="block py-4 lg:pe-8">
      <span className="text-sm font-medium">{label}</span>
      <textarea
        value={value}
        onChange={(event) => onChange(event.target.value)}
        rows={rows}
        spellCheck={false}
        autoCapitalize="off"
        autoCorrect="off"
        wrap="off"
        className="mt-2 block w-full resize-y overflow-auto bg-black font-mono text-base leading-6 text-white outline-none focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-white sm:text-[0.8125rem]"
      />
    </label>
  );
}

function List({ heading, lines }: { heading: string; lines: string[] }) {
  return (
    <div className="pt-2 pb-2">
      <h2 className="pb-1 font-sans text-sm font-medium">{heading}</h2>
      {lines.map((line) => (
        <p key={line} className="break-words">
          {line}
        </p>
      ))}
    </div>
  );
}

function Finding({ finding }: { finding: AuditFinding }) {
  const { permission, granted, needed, verdict } = finding;
  const source = finding.sources.find((name) => name.startsWith("event: "));
  switch (verdict) {
    case "missing":
      return (
        <p className="text-[#56d364]">
          + {permission}: {needed} is not granted
        </p>
      );
    case "excess":
      return (
        <p className="text-[#ffd33d]">
          ~ {permission}: {granted} could be {needed}
          {source === undefined ? "" : ` (${source})`}
        </p>
      );
    case "unused":
      return (
        <p className="text-[#ff7b72]">
          - {permission}: {granted} is not used here
        </p>
      );
    case "kept":
    case "needed":
      return (
        <p>
          &nbsp; {permission}: {granted}
        </p>
      );
  }
}

function CopyButton({ label, text }: { label: string; text: () => string }) {
  const [state, setState] = useState<"failed" | "idle" | "done">("idle");
  return (
    <button
      type="button"
      className="cursor-pointer underline underline-offset-4"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text());
          setState("done");
        } catch {
          setState("failed");
        }
        setTimeout(() => setState("idle"), 1_500);
      }}
    >
      {state === "done" ? "Copied" : state === "failed" ? "Copy failed" : label}
    </button>
  );
}

function analyze(code: string) {
  const { entries, graphql } = findMentionedOperations(code, routes);
  const known = entries.flatMap((entry) =>
    entry.alternatives === null
      ? []
      : [{ ...entry, alternatives: entry.alternatives }],
  );
  const { frontier } = solvePermissionContract(known, { baseline: BASELINE });
  return {
    entries: known,
    frontier,
    sometimes: known.flatMap((entry) =>
      conditionalTerms(entry.alternatives).map(
        (term) =>
          `${term.permission}: ${term.level} for ${entry.method} ${entry.template}`,
      ),
    ),
    unknown: [
      ...entries
        .filter(
          ({ alternatives, token }) =>
            alternatives === null && token !== "unsupported",
        )
        .map(routeName),
      ...(graphql ? ["GraphQL queries"] : []),
    ],
    unsupported: entries
      .filter(({ token }) => token === "unsupported")
      .map(routeName),
  };
}

function routeName({ method, template }: { method: string; template: string }) {
  return `${method} ${template}`;
}

type Comparison =
  | { kind: "none" }
  | { kind: "error"; message: string }
  | { kind: "findings"; findings: AuditFinding[] };

function compare(
  needs: ReturnType<typeof analyze>,
  grants: string,
): Comparison {
  if (grants.trim() === "") {
    return { kind: "none" };
  }
  try {
    const { findings } = auditGrantedAccess(
      { routes: needs.entries, manualKeeps: {} },
      parseGrantedAccess(grants),
    );
    return { kind: "findings", findings };
  } catch {
    return {
      kind: "error",
      message: "Paste an app.yml, a manifest, or JSON with a permissions map.",
    };
  }
}

function format(assignment: PermissionAssignment): string {
  return Object.entries(assignment)
    .map(([permission, level]) => `${permission}: ${level}`)
    .join(" + ");
}
