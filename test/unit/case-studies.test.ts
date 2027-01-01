import { readFile } from "node:fs/promises";

import { describe, expect, it } from "vitest";

import projects from "../../case-studies/projects.json" with { type: "json" };
import results from "../../case-studies/results.json" with { type: "json" };

describe("real-project results", () => {
  it("cover every listed project at its pinned commit", () => {
    const pins = (items: Array<{ name: string; commit: string }>) =>
      items.map(({ name, commit }) => `${name}@${commit}`).sort();
    expect(pins(results)).toEqual(pins(projects));
  });

  it("match the table in the README", async () => {
    const readme = await readFile(
      new URL("../../README.md", import.meta.url),
      "utf8",
    );
    for (const { name, requests, routes, permissions } of results) {
      const access = Object.entries(permissions)
        .map(([permission, level]) => `${permission}: ${level}`)
        .join(", ");
      expect(readme).toContain(
        `| [${name}](https://github.com/${name}) | ${requests.toLocaleString("en-US")} | ${routes.length} | ${access} |`,
      );
    }
  });
});
