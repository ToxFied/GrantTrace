import { runAnalyze } from "./analyze.js";
import { runAudit } from "./audit.js";
import { runCheck } from "./check.js";
import { defaultCliContext, type CliContext, writeLine } from "./context.js";
import { runDoctor } from "./doctor.js";
import { ExitCode, type ExitCodeValue } from "./exit-codes.js";
import { runExplain } from "./explain.js";
import { runFrontier } from "./frontier.js";
import { runInit } from "./init.js";
import { runKeep } from "./keep.js";
import { runRecord } from "./record.js";
import { runProve } from "./prove.js";
import { runScenario } from "./scenario.js";
import { TOOL_VERSION } from "../version.js";

const COMMANDS = {
  analyze: runAnalyze,
  audit: runAudit,
  check: runCheck,
  doctor: runDoctor,
  explain: runExplain,
  frontier: runFrontier,
  init: runInit,
  keep: runKeep,
  prove: runProve,
  record: runRecord,
  scenario: runScenario,
} as const;
type CommandName = keyof typeof COMMANDS;

export async function runCli(
  args: string[],
  context: CliContext = defaultCliContext(),
): Promise<ExitCodeValue> {
  const [command, ...commandArgs] = args;
  if (command !== undefined && isCommand(command)) {
    return COMMANDS[command](commandArgs, context);
  }
  if (command === "help") {
    const [helpCommand, ...unexpected] = commandArgs;
    if (helpCommand === undefined) {
      writeLine(context.stdout, helpText());
      return ExitCode.success;
    }
    if (unexpected.length > 0) {
      writeLine(context.stderr, "Usage: granttrace help [command]");
      return ExitCode.usage;
    }
    return runCli([helpCommand, "--help"], context);
  }
  if (command === "--version" || command === "-v" || command === "version") {
    writeLine(context.stdout, TOOL_VERSION);
    return ExitCode.success;
  }
  if (command === "--help" || command === "-h" || command === undefined) {
    writeLine(context.stdout, helpText());
    return ExitCode.success;
  }

  const suggestion = suggestCommand(command);
  writeLine(
    context.stderr,
    [
      "GrantTrace command not found",
      "",
      ...(suggestion === null
        ? []
        : ["Did you mean", `  granttrace ${suggestion}`, ""]),
      "Next",
      "  granttrace --help",
      "",
    ].join("\n"),
  );
  return ExitCode.usage;
}

function isCommand(name: string): name is CommandName {
  return Object.hasOwn(COMMANDS, name);
}

function helpText(): string {
  return [
    `GrantTrace ${TOOL_VERSION}`,
    "Find the GitHub App permissions your tests actually use",
    "",
    "Start",
    "  granttrace record <name> -- <test command>",
    "",
    "Everyday",
    "  record     Run a command, observe its GitHub requests, review the result",
    "  check      Compare recordings with the accepted contract, in CI or locally",
    "  audit      Compare the permissions an App is granted with the contract",
    "  explain    Show what one request, Octokit method or webhook event needs",
    "",
    "Contract",
    "  scenario   List, inspect or remove recordings",
    "  frontier   Choose between equally small permission sets",
    "  keep       Record a permission you need but cannot test",
    "",
    "More",
    "  prove      Rerun a scenario against GitHub with only its permissions",
    "  doctor     Diagnose local state and live prerequisites",
    "  init       Create private local state explicitly",
    "  analyze    Read one recording file without writing",
    "",
    "Run granttrace help <command> for usage.",
    "",
    "A contract covers the GitHub REST requests your scenarios make, nothing else.",
    "",
  ].join("\n");
}

function suggestCommand(input: string): CommandName | null {
  if (input.length > 64 || !/^[a-z-]+$/u.test(input)) {
    return null;
  }

  const ranked = Object.keys(COMMANDS).filter(isCommand).map((command) => ({
    command,
    distance: editDistance(input, command),
  })).sort(
    (left, right) =>
      left.distance - right.distance || left.command.localeCompare(right.command),
  );
  const closest = ranked[0];
  const maximumDistance = input.length <= 4 ? 1 : 2;
  return closest !== undefined && closest.distance <= maximumDistance
    ? closest.command
    : null;
}

function editDistance(left: string, right: string): number {
  let previous = Array.from({ length: right.length + 1 }, (_, index) => index);

  for (let leftIndex = 0; leftIndex < left.length; leftIndex += 1) {
    const current = [leftIndex + 1];
    for (let rightIndex = 0; rightIndex < right.length; rightIndex += 1) {
      const substitution =
        (previous[rightIndex] ?? 0) +
        (left[leftIndex] === right[rightIndex] ? 0 : 1);
      current.push(
        Math.min(
          (current[rightIndex] ?? leftIndex + 1) + 1,
          (previous[rightIndex + 1] ?? rightIndex + 1) + 1,
          substitution,
        ),
      );
    }
    previous = current;
  }

  return previous[right.length] ?? right.length;
}
