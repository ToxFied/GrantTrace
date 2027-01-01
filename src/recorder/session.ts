import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { z } from "zod";

import {
  appendPrivateLine,
  loadObservations,
  readPrivateLines,
} from "../contract/observation-file.js";
import { ObservationSchema, type Observation } from "../contract/observation.js";

const STARTED = "started.ndjson";
const StartedSchema = z.strictObject({
  id: z.uuid(),
  observation: ObservationSchema.optional(),
});

/**
 * Notes that a request was sent, and returns the function that says its
 * observation was saved. Test runners kill their workers without an exit event,
 * so a request nobody waited for would otherwise be lost.
 */
export function noteStarted(
  observationsFile: string,
  observation: Observation,
): () => void {
  const path = join(dirname(observationsFile), STARTED);
  const id = randomUUID();
  appendPrivateLine(path, JSON.stringify({ id, observation }));
  return () => appendPrivateLine(path, JSON.stringify({ id }));
}

/** Every request of a session, with a null status where no answer was seen. */
export async function loadSession(
  sessionDirectory: string,
): Promise<Observation[]> {
  const observationsFile = join(sessionDirectory, "observations.ndjson");
  const startedFile = join(sessionDirectory, STARTED);
  const observations = existsSync(observationsFile)
    ? await loadObservations(observationsFile)
    : [];
  const unanswered = new Map<string, Observation>();
  for (const line of existsSync(startedFile)
    ? await readPrivateLines(startedFile)
    : []) {
    const { id, observation } = StartedSchema.parse(JSON.parse(line));
    if (observation === undefined) {
      unanswered.delete(id);
    } else {
      unanswered.set(id, observation);
    }
  }
  return [...observations, ...unanswered.values()];
}
