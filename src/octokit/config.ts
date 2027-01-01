import {
  closeSync,
  constants,
  fstatSync,
  lstatSync,
  openSync,
} from "node:fs";
import { isAbsolute, join } from "node:path";

import { z } from "zod";

import type { PermissionCatalog } from "../evidence/catalog.js";
import { githubPermissionCatalog } from "../evidence/catalog.js";
import { ScenarioNameSchema } from "../permissions/schema.js";
import { parseApiUrl } from "../runtime/api-url.js";

const RecorderEnvironmentSchema = z.strictObject({
  GRANTTRACE_RECORDING: z.literal("1"),
  GRANTTRACE_SCENARIO: ScenarioNameSchema,
  GRANTTRACE_SESSION_DIR: z.string().min(1).max(4_096),
  GRANTTRACE_API_URL: z.string().transform(parseApiUrl).optional(),
  GRANTTRACE_SHOW_UNKNOWN: z.literal("1").optional(),
});

export type RecorderConfig = {
  scenario: string;
  sessionDirectory: string;
  observationsFile: string;
  markerFile: string;
  catalog: PermissionCatalog;
  /** A stand-in for api.github.com that the test suite talks to. */
  apiUrl: string | null;
  /** Print the path of a request that matches no route. */
  showUnknown: boolean;
};

export function loadRecorderConfig(
  environment: NodeJS.ProcessEnv,
): RecorderConfig | null {
  if (environment["GRANTTRACE_RECORDING"] !== "1") {
    return null;
  }

  const parsed = RecorderEnvironmentSchema.parse({
    GRANTTRACE_RECORDING: environment["GRANTTRACE_RECORDING"],
    GRANTTRACE_SCENARIO: environment["GRANTTRACE_SCENARIO"],
    GRANTTRACE_SESSION_DIR: environment["GRANTTRACE_SESSION_DIR"],
    GRANTTRACE_API_URL: environment["GRANTTRACE_API_URL"],
    GRANTTRACE_SHOW_UNKNOWN: environment["GRANTTRACE_SHOW_UNKNOWN"],
  });

  return createRecorderConfig(
    parsed.GRANTTRACE_SCENARIO,
    parsed.GRANTTRACE_SESSION_DIR,
    githubPermissionCatalog,
    {
      apiUrl: parsed.GRANTTRACE_API_URL ?? null,
      showUnknown: parsed.GRANTTRACE_SHOW_UNKNOWN === "1",
    },
  );
}

export function createRecorderConfig(
  scenarioInput: string,
  sessionDirectory: string,
  catalog: PermissionCatalog = githubPermissionCatalog,
  {
    apiUrl = null,
    showUnknown = false,
  }: { apiUrl?: string | null; showUnknown?: boolean } = {},
): RecorderConfig {
  const scenario = ScenarioNameSchema.parse(scenarioInput);
  validateSessionDirectory(sessionDirectory);

  return {
    scenario,
    sessionDirectory,
    observationsFile: join(sessionDirectory, "observations.ndjson"),
    markerFile: join(sessionDirectory, "plugin-loaded"),
    catalog,
    apiUrl,
    showUnknown,
  };
}

function validateSessionDirectory(path: string): void {
  if (!isAbsolute(path)) {
    throw new Error("GrantTrace session directory must be absolute.");
  }

  let descriptor: number | null = null;
  try {
    if (process.platform === "win32") {
      const stat = lstatSync(path);
      if (
        !stat.isDirectory() ||
        stat.isSymbolicLink() ||
        !ownedByCurrentUser(stat) ||
        !hasPrivateMode(stat)
      ) {
        throw new Error("Unsafe GrantTrace session directory.");
      }
      return;
    }
    descriptor = openSync(
      path,
      constants.O_RDONLY |
        constants.O_DIRECTORY |
        (constants.O_NOFOLLOW ?? 0),
    );
    const stat = fstatSync(descriptor);
    if (
      !stat.isDirectory() ||
      !ownedByCurrentUser(stat) ||
      !hasPrivateMode(stat)
    ) {
      throw new Error("Unsafe GrantTrace session directory.");
    }
  } catch {
    throw new Error("GrantTrace session directory is unavailable.");
  } finally {
    if (descriptor !== null) {
      closeSync(descriptor);
    }
  }
}

function ownedByCurrentUser(details: { uid: number }): boolean {
  const uid = process.getuid?.();
  return uid === undefined || details.uid === uid;
}

function hasPrivateMode(details: { mode: number }): boolean {
  return (
    process.platform === "win32" ||
    (details.mode & 0o777) === 0o700
  );
}
