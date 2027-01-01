import { createHash } from "node:crypto";

import { compareAscii } from "../deterministic.js";
import { canonicalDNFKey, canonicalizeDNF } from "../permissions/canonical.js";
import type {
  CanonicalRoute,
  PermissionDNF,
} from "../permissions/types.js";
import { RouteTable } from "../routes/table.js";
import {
  GITHUB_REST_CATALOG_ENTRIES,
  type CatalogEntry,
} from "./entries.js";
import { GITHUB_REST_SOURCE } from "./github-rest.generated.js";

export { GITHUB_REST_CATALOG_ENTRIES, type CatalogEntry };

export type CatalogIdentity = {
  source: string;
  version: string;
  checksum: `sha256:${string}`;
};

export interface PermissionCatalog {
  readonly identity: CatalogIdentity;
  has(route: CanonicalRoute): boolean;
  lookup(route: CanonicalRoute): PermissionDNF | null;
  /** Finds the documented route for a concrete path such as `/repos/a/b`. */
  match(method: string, pathname: string): CanonicalRoute | null;
}

export class GitHubPermissionCatalog implements PermissionCatalog {
  readonly #entries: ReadonlyMap<string, CatalogEntry>;
  readonly #routes: RouteTable;
  public readonly identity: CatalogIdentity;

  /** Custom entries need their own provenance. */
  public constructor(
    entries: readonly CatalogEntry[] = GITHUB_REST_CATALOG_ENTRIES,
    provenance?: Pick<CatalogIdentity, "source" | "version">,
  ) {
    this.#entries = new Map(entries.map((entry) => [routeKey(entry), entry]));
    if (this.#entries.size !== entries.length) {
      throw new Error("The permission catalog contains a duplicate route.");
    }
    this.#routes = new RouteTable(entries);

    if (entries === GITHUB_REST_CATALOG_ENTRIES && provenance === undefined) {
      this.identity = {
        source: "github-docs",
        version: `2026-03-10.${GITHUB_REST_SOURCE.date.replaceAll("-", "")}`,
        checksum: GITHUB_REST_SOURCE.checksum,
      };
      return;
    }
    if (provenance === undefined) {
      throw new Error(
        "Custom permission catalogs require explicit source and version provenance.",
      );
    }
    if (
      !/^[a-z0-9_-]{1,64}$/u.test(provenance.source) ||
      !/^[A-Za-z0-9._-]{1,80}$/u.test(provenance.version)
    ) {
      throw new Error("Permission catalog provenance is invalid.");
    }
    this.identity = { ...provenance, checksum: checksumEntries(entries) };
  }

  public has(route: CanonicalRoute): boolean {
    return this.#entries.has(routeKey(route));
  }

  public lookup(route: CanonicalRoute): PermissionDNF | null {
    const alternatives = this.#entries.get(routeKey(route))?.alternatives;
    return alternatives == null ? null : canonicalizeDNF(alternatives);
  }

  public match(method: string, pathname: string): CanonicalRoute | null {
    return this.#routes.match(method, pathname);
  }
}

export const githubPermissionCatalog = new GitHubPermissionCatalog();

function checksumEntries(entries: readonly CatalogEntry[]): `sha256:${string}` {
  const payload = entries
    .map((entry) =>
      [
        routeKey(entry),
        entry.alternatives === null ? "" : canonicalDNFKey(entry.alternatives),
        entry.documentation,
      ].join(" "),
    )
    .sort(compareAscii)
    .join("\n");
  return `sha256:${createHash("sha256").update(payload, "utf8").digest("hex")}`;
}

function routeKey(route: Pick<CanonicalRoute, "method" | "template">): string {
  return `${route.method.toUpperCase()} ${route.template}`;
}
