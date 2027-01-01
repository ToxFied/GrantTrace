import { randomBytes } from "node:crypto";
import {
  closeSync,
  constants,
  fstatSync,
  lstatSync,
  openSync,
  writeSync,
  type Stats,
} from "node:fs";
import { rename, unlink, writeFile } from "node:fs/promises";
import { dirname } from "node:path";

import { canonicalDNFKey, canonicalizeDNF } from "../permissions/canonical.js";
import { compareAscii } from "../deterministic.js";
import { ObservationSchema, type Observation } from "./observation.js";
import {
  BoundedFileError,
  readBoundedRegularFile,
} from "../security/bounded-file.js";

const MAX_OBSERVATION_BYTES = 10 * 1024 * 1024;
const MAX_OBSERVATIONS = 10_000;
const MAX_LINE_BYTES = 64 * 1024;

export class ObservationFileError extends Error {
  public constructor(message: string) {
    super(message);
    this.name = "ObservationFileError";
  }
}

/**
 * Synchronous on purpose. A test runner may call `process.exit` right after the
 * last response, and a single O_APPEND write cannot interleave with the writes
 * of other workers in the same recording.
 */
export function appendObservation(
  path: string,
  observation: Observation,
): void {
  appendPrivateLine(path, serializeObservation(observation).trimEnd());
}

export function appendPrivateLine(path: string, line: string): void {
  const record = Buffer.from(`${line}\n`, "utf8");
  if (record.byteLength > MAX_LINE_BYTES) {
    throw new ObservationFileError(
      "Observation record exceeds the size limit.",
    );
  }

  assertPrivateSessionDirectory(dirname(path));
  const descriptor = openSync(
    path,
    constants.O_WRONLY |
      constants.O_CREAT |
      constants.O_APPEND |
      constants.O_NONBLOCK |
      (constants.O_NOFOLLOW ?? 0),
    0o600,
  );
  try {
    const details = fstatSync(descriptor);
    if (
      !details.isFile() ||
      details.nlink !== 1 ||
      !ownedByCurrentUser(details) ||
      !hasPrivateMode(details, 0o600)
    ) {
      throw new ObservationFileError("Observation file is unsafe.");
    }
    if (details.size > MAX_OBSERVATION_BYTES - record.byteLength) {
      throw new ObservationFileError(
        "Observation file exceeds the size limit.",
      );
    }
    if (writeSync(descriptor, record) !== record.byteLength) {
      throw new ObservationFileError("Observation record was cut short.");
    }
  } finally {
    closeSync(descriptor);
  }
}

export async function loadObservations(path: string): Promise<Observation[]> {
  const lines = await readPrivateLines(path);
  if (lines.length > MAX_OBSERVATIONS) {
    throw new ObservationFileError("Observation file has too many records.");
  }

  return lines.map((line, index) => {
    if (Buffer.byteLength(line, "utf8") > MAX_LINE_BYTES) {
      throw new ObservationFileError(
        `Observation record ${index + 1} exceeds the size limit.`,
      );
    }

    try {
      return canonicalizeObservation(ObservationSchema.parse(JSON.parse(line)));
    } catch {
      throw new ObservationFileError(
        `Observation record ${index + 1} is invalid.`,
      );
    }
  });
}

export async function readPrivateLines(path: string): Promise<string[]> {
  try {
    const content = await readBoundedRegularFile(path, MAX_OBSERVATION_BYTES);
    return content
      .toString("utf8")
      .split(/\r?\n/u)
      .filter((line) => line.length > 0);
  } catch (error) {
    if (error instanceof BoundedFileError && error.code === "too_large") {
      throw new ObservationFileError(
        "Observation file exceeds the size limit.",
      );
    }
    throw new ObservationFileError(
      isMissingFile(error)
        ? "Observation file does not exist."
        : "Observation file could not be read.",
    );
  }
}

export async function writeObservations(
  path: string,
  observations: Observation[],
): Promise<void> {
  const content = sortObservations(observations)
    .map(serializeObservation)
    .join("");
  const temporaryPath = `${path}.tmp-${process.pid}-${randomBytes(6).toString("hex")}`;
  try {
    await writeFile(temporaryPath, content, {
      encoding: "utf8",
      flag: "wx",
      mode: 0o600,
    });
    await rename(temporaryPath, path);
  } catch (error) {
    await unlink(temporaryPath).catch(() => undefined);
    throw error;
  }
}

export function serializeObservation(observation: Observation): string {
  const canonical = canonicalizeObservation(ObservationSchema.parse(observation));
  return `${JSON.stringify(canonical)}\n`;
}

export function sortObservations(
  observations: Observation[],
): Observation[] {
  return observations
    .map(canonicalizeObservation)
    .sort((left, right) =>
      compareAscii(observationKey(left), observationKey(right)),
    );
}

function canonicalizeObservation(observation: Observation): Observation {
  return {
    schemaVersion: 1,
    scenario: observation.scenario,
    method: observation.method,
    routeTemplate: observation.routeTemplate,
    status: observation.status,
    requirements:
      observation.requirements === null
        ? null
        : canonicalizeDNF(observation.requirements),
    evidenceSource: observation.evidenceSource,
    finding: observation.finding,
  };
}

function observationKey(observation: Observation): string {
  const requirements =
    observation.requirements === null
      ? ""
      : canonicalDNFKey(observation.requirements);
  return [
    observation.scenario,
    observation.method,
    observation.routeTemplate ?? "",
    String(observation.status ?? ""),
    requirements,
    observation.evidenceSource,
    observation.finding ?? "",
  ].join("\u0000");
}

function isMissingFile(error: unknown): boolean {
  return (
    error instanceof Error &&
    "code" in error &&
    (error as NodeJS.ErrnoException).code === "ENOENT"
  );
}

function assertPrivateSessionDirectory(path: string): void {
  // Windows cannot open a directory for a descriptor-based check.
  const details =
    process.platform === "win32" ? lstatSync(path) : directoryDetails(path);
  if (
    !details.isDirectory() ||
    details.isSymbolicLink() ||
    !ownedByCurrentUser(details) ||
    !hasPrivateMode(details, 0o700)
  ) {
    throw new ObservationFileError("Recorder session directory is unsafe.");
  }
}

function directoryDetails(path: string): Stats {
  const descriptor = openSync(
    path,
    constants.O_RDONLY |
      constants.O_DIRECTORY |
      (constants.O_NOFOLLOW ?? 0),
  );
  try {
    return fstatSync(descriptor);
  } finally {
    closeSync(descriptor);
  }
}

function ownedByCurrentUser(details: { uid: number }): boolean {
  const uid = process.getuid?.();
  return uid === undefined || details.uid === uid;
}

function hasPrivateMode(
  details: { mode: number },
  expected: number,
): boolean {
  return (
    process.platform === "win32" ||
    (details.mode & 0o777) === expected
  );
}
