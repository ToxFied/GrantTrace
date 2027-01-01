import { createInterface } from "node:readline/promises";

import type { LiveFixtureConfig } from "../proof/live-config.js";
import type { ProofExecutionDependencies } from "../proof/orchestrator.js";
import type { LocalOperationLock } from "../security/local-state.js";

export type CliContext = {
  cwd: string;
  environment: NodeJS.ProcessEnv;
  stdout: Pick<NodeJS.WriteStream, "write">;
  stderr: Pick<NodeJS.WriteStream, "write">;
  confirm?: (question: string) => Promise<boolean>;
  proofDependencies?: ProofExecutionDependencies;
  loadLiveFixtureConfig?: (
    environment: NodeJS.ProcessEnv,
  ) => LiveFixtureConfig;
  recordDependencies?: {
    removeSession?: (path: string) => Promise<void>;
  };
  frontierDependencies?: {
    acquireOperationLock?: (cwd: string) => Promise<LocalOperationLock>;
  };
  keepDependencies?: {
    acquireOperationLock?: (cwd: string) => Promise<LocalOperationLock>;
  };
};

export function defaultCliContext(): CliContext {
  const color =
    process.stdin.isTTY &&
    process.stdout.isTTY &&
    process.env["NO_COLOR"] === undefined;
  const context: CliContext = {
    cwd: process.cwd(),
    environment: process.env,
    stdout: styledWriter(process.stdout, color),
    stderr: styledWriter(process.stderr, color),
  };
  if (process.stdin.isTTY && process.stdout.isTTY) {
    context.confirm = (question) => confirmInTerminal(question, color);
  }
  return context;
}

export function writeLine(
  stream: Pick<NodeJS.WriteStream, "write">,
  value: string,
): void {
  stream.write(value.endsWith("\n") ? value : `${value}\n`);
}

function styledWriter(
  stream: NodeJS.WriteStream,
  enabled: boolean,
): Pick<NodeJS.WriteStream, "write"> {
  return {
    write(value: string | Uint8Array): boolean {
      if (!enabled || typeof value !== "string") {
        return stream.write(value);
      }
      return stream.write(styleCliOutput(value));
    },
  };
}

const ANSI = {
  bold: "\u001b[1m",
  dim: "\u001b[2m",
  red: "\u001b[31m",
  green: "\u001b[32m",
  yellow: "\u001b[33m",
  reset: "\u001b[0m",
} as const;

/**
 * Colors finished plain text, so renderers and tests never see escape codes.
 * Titles carry the outcome, headings start at column 0, changes carry a sign.
 */
export function styleCliOutput(value: string): string {
  return value
    .split("\n")
    .map((line) => {
      const style = lineStyle(line);
      return style === "" ? line : `${style}${line}${ANSI.reset}`;
    })
    .join("\n");
}

function lineStyle(line: string): string {
  const { bold, dim, green, red, yellow } = ANSI;
  if (/^GrantTrace\b/u.test(line)) {
    if (/ (?:failed|blocked|interrupted|timed out|not found)$/u.test(line)) {
      return bold + red;
    }
    if (/ required$/u.test(line)) {
      return bold + yellow;
    }
    return / (?:passed|accepted|complete|initialized|recording)$/u.test(line)
      ? bold + green
      : bold;
  }
  if (/^  [+~-] /u.test(line)) {
    return { "+": green, "~": yellow, "-": red }[line[2] as "+" | "-" | "~"];
  }
  if (/^      [A-Z]+ +\//u.test(line) || /^(?:Covers only|metadata: read comes)/u.test(line)) {
    return dim;
  }
  if (/^  granttrace /u.test(line) || /^[A-Z][A-Za-z ()-]+$/u.test(line)) {
    return bold;
  }
  return "";
}

async function confirmInTerminal(
  question: string,
  color: boolean,
): Promise<boolean> {
  const prompt = createInterface({
    input: process.stdin,
    output: process.stdout,
  });
  try {
    const styledQuestion = color
      ? `${ANSI.bold}${question}${ANSI.reset}`
      : question;
    const answer = (await prompt.question(styledQuestion)).trim().toLowerCase();
    return answer === "y" || answer === "yes";
  } finally {
    prompt.close();
  }
}
