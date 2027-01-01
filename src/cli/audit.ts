import { join, resolve } from "node:path";

import { auditGrantedAccess } from "../contract/audit.js";
import {
  GrantedAccessError,
  parseGrantedAccess,
  type GrantedAccess,
} from "../contract/granted-access.js";
import { readContract } from "../contract/serialize.js";
import { auditMatches, renderAudit } from "../reporting/audit-output.js";
import {
  BoundedFileError,
  readBoundedRegularFile,
} from "../security/bounded-file.js";
import { writeLine, type CliContext } from "./context.js";
import { ExitCode, type ExitCodeValue } from "./exit-codes.js";

const MAX_INPUT_BYTES = 256 * 1024;
const HELP = [
  "Compare an App's granted permissions with its accepted contract",
  "",
  "Usage",
  "  granttrace audit <file> [--format <text|json>]",
  "",
  "The file can be a Probot app.yml, a GitHub App manifest, or JSON from",
  "GET /app or GET /app/installations/{installation_id}.",
  "",
  "Webhook events count too: subscribing to issue_comment needs issues: read",
  "even when no request does. Exits 6 when a permission should change.",
  "",
].join("\n");

export async function runAudit(
  args: string[],
  context: CliContext,
): Promise<ExitCodeValue> {
  if (args.length === 1 && (args[0] === "--help" || args[0] === "-h")) {
    writeLine(context.stdout, HELP);
    return ExitCode.success;
  }
  const options = parseArguments(args);
  if (options === null) {
    writeLine(context.stderr, HELP);
    return ExitCode.usage;
  }

  let access: GrantedAccess;
  try {
    const source = await readBoundedRegularFile(
      resolve(context.cwd, options.file),
      MAX_INPUT_BYTES,
    );
    access = parseGrantedAccess(source.toString("utf8"));
  } catch (error) {
    return failed(
      context,
      error instanceof GrantedAccessError
        ? error.message
        : error instanceof BoundedFileError
          ? "The file must be a regular file under 256 KB."
          : "The file could not be read.",
    );
  }

  let contract: Awaited<ReturnType<typeof readContract>>;
  try {
    contract = await readContract(join(context.cwd, "granttrace.lock.json"));
  } catch {
    return failed(
      context,
      "There is no valid granttrace.lock.json here. Record a scenario and accept it first.",
    );
  }

  const audit = auditGrantedAccess(contract, access);
  const code = auditMatches(audit)
    ? ExitCode.success
    : ExitCode.contractChanged;
  if (options.format === "json") {
    writeLine(
      context.stdout,
      JSON.stringify(
        {
          schemaVersion: 1,
          exitCode: code,
          ...audit,
          unaccounted: contract.unknowns,
        },
        null,
        2,
      ),
    );
  } else {
    writeLine(context.stdout, renderAudit(audit, contract));
  }
  return code;
}

function failed(context: CliContext, reason: string): ExitCodeValue {
  writeLine(context.stderr, `GrantTrace audit failed\n\n${reason}\n`);
  return ExitCode.analysisFailure;
}

function parseArguments(
  args: readonly string[],
): { file: string; format: "json" | "text" } | null {
  let file: string | null = null;
  let format: "json" | "text" | null = null;
  for (let index = 0; index < args.length; index += 1) {
    const argument = args[index] ?? "";
    if (argument === "--format" && format === null) {
      index += 1;
      const value = args[index];
      if (value !== "json" && value !== "text") {
        return null;
      }
      format = value;
    } else if (!argument.startsWith("-") && file === null) {
      file = argument;
    } else {
      return null;
    }
  }
  return file === null ? null : { file, format: format ?? "text" };
}
