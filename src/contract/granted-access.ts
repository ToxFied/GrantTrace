import { parse } from "yaml";
import { z } from "zod";

import {
  PermissionLevelSchema,
  PermissionNameSchema,
} from "../permissions/schema.js";
import type { PermissionAssignment } from "../permissions/types.js";

export type GrantedAccess = {
  permissions: PermissionAssignment;
  events: string[];
};

export class GrantedAccessError extends Error {
  public constructor(message: string) {
    super(message);
    this.name = "GrantedAccessError";
  }
}

const LevelSchema = z.union([PermissionLevelSchema, z.literal("none")]);
const PermissionsSchema = z.record(PermissionNameSchema, LevelSchema);
const EventsSchema = z
  .array(z.string().regex(/^[a-z][a-z0-9_]{0,63}$/u))
  .nullish()
  .transform((events) => events ?? []);

// A manifest has `default_permissions`. GitHub's API answers with `permissions`.
const DocumentSchema = z.union([
  z
    .object({
      default_permissions: PermissionsSchema,
      default_events: EventsSchema,
    })
    .transform((app) => ({
      permissions: app.default_permissions,
      events: app.default_events,
    })),
  z.object({ permissions: PermissionsSchema, events: EventsSchema }),
]);

/** Reads an app.yml, an App manifest, or GitHub's App or installation JSON. */
export function parseGrantedAccess(source: string): GrantedAccess {
  let document: unknown;
  try {
    // YAML 1.2 is a superset of JSON. Aliases are off, so a small file cannot
    // expand into a large one.
    document = parse(source, { maxAliasCount: 0, logLevel: "error" });
  } catch {
    throw new GrantedAccessError("The file is not valid YAML or JSON.");
  }
  const result = DocumentSchema.safeParse(document);
  if (!result.success) {
    throw new GrantedAccessError(
      "The file needs a default_permissions or permissions map with read, write or admin values.",
    );
  }
  return {
    permissions: Object.fromEntries(
      Object.entries(result.data.permissions).flatMap(([permission, level]) =>
        level === "none" ? [] : [[permission, level]],
      ),
    ),
    events: [...new Set(result.data.events)].sort(),
  };
}
