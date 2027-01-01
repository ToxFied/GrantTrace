import {
  access,
  mkdtemp,
  rm,
} from "node:fs/promises";
import { join, resolve } from "node:path";

import { writeObservations } from "../contract/observation-file.js";
import type { Observation } from "../contract/observation.js";
import { ScenarioNameSchema } from "../permissions/schema.js";
import { loadSession } from "../recorder/session.js";
import { readSkippedHost } from "../recorder/skipped-hosts.js";
import {
  renderInstrumentationError,
  section,
  skippedHostLines,
} from "../reporting/terminal.js";
import { parseApiUrl } from "../runtime/api-url.js";
import { injectRuntimePreload } from "../runtime/injection.js";
import type { CliContext } from "./context.js";
import { writeLine } from "./context.js";
import { ExitCode, type ExitCodeValue } from "./exit-codes.js";
import { runCheck } from "./check.js";
import { NODE_IS_SUPPORTED, NODE_REQUIREMENT } from "./node-support.js";
import {
  ensureStateIsIgnored,
  initializeProjectState,
} from "./init.js";
import { parseScenarioCommand } from "./scenario-command.js";
import { runManagedChild } from "../security/managed-child.js";
import {
  acquireLocalOperationLock,
  ensurePrivateStateSubdirectory,
  inspectLocalState,
  type LocalOperationLock,
  stateIgnorePresent,
} from "../security/local-state.js";

export async function runRecord(
  args: string[],
  context: CliContext,
): Promise<ExitCodeValue> {
  if (args.length === 1 && (args[0] === "--help" || args[0] === "-h")) {
    writeLine(
      context.stdout,
      [
        "Record one named test scenario",
        "",
        "Usage",
        "  granttrace record <name> [options] -- <command> [args...]",
        "",
        "Runs the command, watches its requests to GitHub and shows what changed",
        "against the accepted contract. In a terminal it asks before accepting.",
        "",
        "Options",
        "  --api-url <url>  Also record a server that stands in for api.github.com,",
        "                   such as http://localhost:3000. On localhost, leave the",
        "                   port out to match any port.",
        "  --no-review      Only save the recording. Run granttrace check later.",
        "  --show-unknown   Print the path of each request that matches no GitHub route.",
        "  --timeout <time> Stop the command after this long, 15m by default.",
        "",
        "The command runs without a shell. URLs, headers and bodies are never saved.",
        "",
      ].join("\n"),
    );
    return ExitCode.success;
  }
  const recordOptions = parseRecordOptions(args);
  if (recordOptions === null) {
    writeLine(
      context.stderr,
      "GrantTrace record usage error: --api-url needs an http or https URL, such as http://localhost:3000.",
    );
    return ExitCode.usage;
  }
  const parsedResult = parseScenarioCommand(
    recordOptions.args,
    60 * 60 * 1_000,
  );
  if (!parsedResult.success) {
    writeLine(
      context.stderr,
      [
        `GrantTrace record usage error: ${parsedResult.message}`,
        "",
        "Usage",
        "  granttrace record <name> [--timeout 15m] -- <command> [args...]",
        "",
      ].join("\n"),
    );
    return ExitCode.usage;
  }
  const parsed = parsedResult.value;

  let scenario: string;
  try {
    scenario = ScenarioNameSchema.parse(parsed.scenario);
  } catch {
    writeLine(
      context.stderr,
      "GrantTrace record failed: scenario names must use lowercase letters, numbers, hyphens, or underscores.",
    );
    return ExitCode.usage;
  }

  if (!NODE_IS_SUPPORTED) {
    writeLine(
      context.stderr,
      `GrantTrace record failed\n\n${NODE_REQUIREMENT}.\n`,
    );
    return ExitCode.instrumentation;
  }

  let state = await inspectLocalState(context.cwd);
  let initialized = false;
  try {
    if (state.issue === "missing") {
      await initializeProjectState(context.cwd);
      initialized = true;
      state = await inspectLocalState(context.cwd);
    } else if (
      state.ready &&
      state.staleSessions === 0 &&
      !(await stateIgnorePresent(context.cwd))
    ) {
      await ensureStateIsIgnored(context.cwd);
      initialized = true;
    }
  } catch {
    writeLine(
      context.stderr,
      [
        "GrantTrace record blocked",
        "",
        "Private ignored local state could not be prepared safely.",
        "",
        "Next",
        "  Run granttrace init for details.",
        "  Run granttrace doctor after correcting the local state.",
        "",
      ].join("\n"),
    );
    return ExitCode.analysisFailure;
  }

  if (
    !state.ready ||
    state.staleSessions > 0 ||
    !(await stateIgnorePresent(context.cwd))
  ) {
    writeLine(
      context.stderr,
      [
        "GrantTrace record blocked",
        "",
        "Private ignored local state is required before a child can run.",
        "",
        "Next",
        "  granttrace init",
        "  granttrace doctor",
        "",
      ].join("\n"),
    );
    return ExitCode.analysisFailure;
  }

  const stateDirectory = join(context.cwd, ".granttrace");
  let sessionsDirectory: string;
  try {
    sessionsDirectory = await ensurePrivateStateSubdirectory(
      context.cwd,
      "sessions",
    );
  } catch {
    writeLine(
      context.stderr,
      "GrantTrace record blocked: local session state is unsafe.",
    );
    return ExitCode.analysisFailure;
  }
  let operationLock: LocalOperationLock;
  try {
    operationLock = await acquireLocalOperationLock(context.cwd);
  } catch {
    writeLine(
      context.stderr,
      [
        "GrantTrace record blocked",
        "",
        "Another GrantTrace operation is active or left a stale lock.",
        "",
        "Next",
        "  Run granttrace doctor and inspect local session state before retrying.",
        "",
      ].join("\n"),
    );
    return ExitCode.analysisFailure;
  }
  let sessionDirectory: string | null = null;
  let resultCode: ExitCodeValue = ExitCode.analysisFailure;
  let pendingObservations: Observation[] | null = null;
  let output: { destination: "stderr" | "stdout"; message: string } | null =
    null;

  try {
    sessionDirectory = await mkdtemp(join(sessionsDirectory, "session-"));

    const childEnvironment = createChildEnvironment(
      context.environment,
      scenario,
      sessionDirectory,
      recordOptions,
    );
    writeLine(
      context.stdout,
      [
        `GrantTrace recording ${scenario}`,
        ...(initialized
          ? ["  Created .granttrace/, private and ignored by Git"]
          : []),
        "",
        "",
      ].join("\n"),
    );
    const result = await runManagedChild({
      command: parsed.command,
      args: parsed.commandArgs,
      cwd: context.cwd,
      environment: childEnvironment,
      timeoutMs: parsed.timeoutMs,
    });

    const skippedHost =
      recordOptions.apiUrl === null
        ? await readSkippedHost(sessionDirectory)
        : null;

    if (result.processTreeCleanupFailed) {
      resultCode = ExitCode.analysisFailure;
      output = {
        destination: "stderr",
        message: [
          "GrantTrace record cleanup failed",
          "",
          "The managed child process tree could not be verified as terminated.",
          "Partial observations were discarded.",
          "",
        ].join("\n"),
      };
    } else if (result.spawnFailed) {
      resultCode = ExitCode.testFailure;
      output = {
        destination: "stderr",
        message: [
          "GrantTrace record failed",
          "",
          "The test process could not be started.",
          "",
          "No contract decision was made.",
          "",
        ].join("\n"),
      };
    } else if (result.interruptedBy !== null) {
      resultCode = ExitCode.interrupted;
      output = {
        destination: "stderr",
        message: [
          "GrantTrace record interrupted",
          "",
          "The terminal interrupted the child. Partial observations were discarded.",
          "",
          "No contract decision was made.",
          "",
        ].join("\n"),
      };
    } else if (result.timedOut) {
      resultCode = ExitCode.testFailure;
      output = {
        destination: "stderr",
        message: [
          "GrantTrace record timed out",
          "",
          "The test process exceeded the configured limit and was terminated.",
          "",
          "No contract decision was made.",
          "",
          "Next",
          "  Fix the hung scenario or retry with --timeout <duration>.",
          "",
        ].join("\n"),
      };
    } else if (result.exitCode !== 0) {
      resultCode =
        result.signal === null ? ExitCode.testFailure : ExitCode.interrupted;
      output = {
        destination: "stderr",
        message: [
          "GrantTrace record failed",
          "",
          result.signal === null
            ? `The command exited with code ${result.exitCode}, so nothing was saved.`
            : `The command was stopped by ${result.signal}, so nothing was saved.`,
          "",
        ].join("\n"),
      };
    } else {
      const markerPath = join(sessionDirectory, "plugin-loaded");
      if (!(await pathExists(markerPath))) {
        resultCode = ExitCode.instrumentation;
        output = {
          destination: "stderr",
          message: renderInstrumentationError(skippedHost),
        };
      } else {
        const observations = await loadSession(sessionDirectory);
        if (
          observations.length === 0 ||
          observations.some(
            (observation) => observation.scenario !== scenario,
          )
        ) {
          resultCode = ExitCode.instrumentation;
          output = {
            destination: "stderr",
            message: renderInstrumentationError(skippedHost),
          };
        } else {
          pendingObservations = observations;
          resultCode = ExitCode.success;
          output = {
            destination: "stdout",
            message: [
              "GrantTrace record complete",
              `  ${observations.length} GitHub request${
                observations.length === 1 ? "" : "s"
              }`,
              "",
              ...(skippedHost === null
                ? []
                : [...section("Not recorded", skippedHostLines(skippedHost)), ""]),
              ...(recordOptions.review
                ? [""]
                : ["Next", "  granttrace check", ""]),
            ].join("\n"),
          };
        }
      }
    }
  } catch {
    resultCode = ExitCode.analysisFailure;
    output = {
      destination: "stderr",
      message:
        "GrantTrace record failed: the child process failed or produced an invalid observation file.",
    };
  }

  const cleaned =
    sessionDirectory === null ||
    (await (context.recordDependencies?.removeSession === undefined
      ? rm(sessionDirectory, { recursive: true, force: true })
      : context.recordDependencies.removeSession(sessionDirectory))
      .then(() => true)
      .catch(() => false));
  if (!cleaned) {
    await operationLock.release().catch(() => undefined);
    writeLine(
      context.stderr,
      [
        "GrantTrace record cleanup failed",
        "",
        "No recording was saved because session cleanup failed.",
        "Inspect .granttrace/sessions/ before retrying.",
        "",
      ].join("\n"),
    );
    return ExitCode.analysisFailure;
  }
  if (pendingObservations !== null) {
    try {
      await writeObservations(
        join(stateDirectory, "observations", `${scenario}.ndjson`),
        pendingObservations,
      );
    } catch {
      await operationLock.release().catch(() => undefined);
      writeLine(
        context.stderr,
        "GrantTrace record failed: the observation file could not be saved.",
      );
      return ExitCode.analysisFailure;
    }
  }
  try {
    await operationLock.release();
  } catch {
    writeLine(
      context.stderr,
      [
        "GrantTrace record cleanup failed",
        "",
        "The operation lock could not be removed. Inspect .granttrace/active-operation before retrying.",
        "",
      ].join("\n"),
    );
    return ExitCode.analysisFailure;
  }
  if (output !== null) {
    writeLine(context[output.destination], output.message);
  }
  if (resultCode !== ExitCode.success || !recordOptions.review) {
    return resultCode;
  }

  const reviewCode = await runCheck([], context, "record");
  if (reviewCode !== ExitCode.contractChanged) {
    return reviewCode;
  }
  if (context.confirm === undefined) {
    return ExitCode.contractChanged;
  }

  writeLine(context.stdout, "");
  let accepted: boolean;
  try {
    accepted = await context.confirm(
      "Accept this permission contract? [y/N] ",
    );
  } catch {
    writeLine(context.stderr, "GrantTrace review interrupted.");
    return ExitCode.interrupted;
  }
  if (!accepted) {
    writeLine(
      context.stdout,
      "Contract not accepted. The recording was saved for later review.",
    );
    return ExitCode.contractChanged;
  }
  return runCheck(["--accept"], context);
}

function createChildEnvironment(
  environment: NodeJS.ProcessEnv,
  scenario: string,
  sessionDirectory: string,
  { apiUrl, showUnknown }: RecordOptions,
): NodeJS.ProcessEnv {
  const childEnvironment = { ...environment };
  delete childEnvironment["GRANTTRACE_RECORDING"];
  delete childEnvironment["GRANTTRACE_SCENARIO"];
  delete childEnvironment["GRANTTRACE_SESSION_DIR"];
  delete childEnvironment["GRANTTRACE_API_URL"];
  delete childEnvironment["GRANTTRACE_SHOW_UNKNOWN"];

  childEnvironment["GRANTTRACE_RECORDING"] = "1";
  childEnvironment["GRANTTRACE_SCENARIO"] = scenario;
  childEnvironment["GRANTTRACE_SESSION_DIR"] = resolve(sessionDirectory);
  if (apiUrl !== null) {
    childEnvironment["GRANTTRACE_API_URL"] = apiUrl;
  }
  if (showUnknown) {
    childEnvironment["GRANTTRACE_SHOW_UNKNOWN"] = "1";
  }
  return injectRuntimePreload(childEnvironment);
}

async function pathExists(path: string): Promise<boolean> {
  try {
    await access(path);
    return true;
  } catch {
    return false;
  }
}

type RecordOptions = {
  args: string[];
  apiUrl: string | null;
  review: boolean;
  showUnknown: boolean;
};

/** Takes the options only `record` has, and leaves the rest for the parser. */
function parseRecordOptions(args: string[]): RecordOptions | null {
  const separator = args.indexOf("--");
  const end = separator < 0 ? args.length : separator;
  const remaining: string[] = [];
  let apiUrl: string | null = null;
  let review = true;
  let showUnknown = false;
  for (let index = 0; index < end; index += 1) {
    const argument = args[index] ?? "";
    if (argument === "--no-review" && review) {
      review = false;
    } else if (argument === "--show-unknown" && !showUnknown) {
      showUnknown = true;
    } else if (argument === "--api-url" && apiUrl === null) {
      index += 1;
      apiUrl = parseApiUrl(index < end ? (args[index] ?? "") : "");
      if (apiUrl === null) {
        return null;
      }
    } else {
      remaining.push(argument);
    }
  }
  return { args: [...remaining, ...args.slice(end)], apiUrl, review, showUnknown };
}
