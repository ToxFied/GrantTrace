import { cp, mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

import { afterEach, beforeEach, expect, it } from "vitest";

import { runCli } from "../../src/cli/main.js";

const example = resolve("examples/triage-bot");
let directory: string;

beforeEach(async () => {
  directory = await mkdtemp(join(tmpdir(), "granttrace-example-"));
  await cp(example, directory, {
    recursive: true,
    filter: (path) => !path.endsWith(".granttrace"),
  });
  await symlink(resolve("node_modules"), join(directory, "node_modules"), "junction");
});

afterEach(async () => {
  await rm(directory, { recursive: true, force: true });
});

// Under "commonjs", tsx compiles Octokit itself instead of letting Node load it.
it.each([
  "module",
  "commonjs",
])("does what the triage-bot README says in a %s project", async (type) => {
  await writeFile(join(directory, "package.json"), JSON.stringify({ type }));
  const readme = await readFile(join(example, "README.md"), "utf8");

  const record = await granttrace(
    "record", "triage", "--",
    process.execPath, "--import", "tsx", "--test", "triage.test.ts",
  );
  expect(record.output).toContain("GrantTrace check passed");
  expect(record.code).toBe(0);

  const audit = await granttrace("audit", "app.yml");
  expect(audit.code).toBe(6);
  expect(readme).toContain(`\`\`\`text\n${audit.output.trim()}\n\`\`\``);
});

async function granttrace(...args: string[]) {
  let output = "";
  const stream = {
    write: (value: string | Uint8Array) => {
      output += String(value);
      return true;
    },
  };
  const code = await runCli(args, {
    cwd: directory,
    environment: process.env,
    stdout: stream,
    stderr: stream,
  });
  return { code, output };
}
