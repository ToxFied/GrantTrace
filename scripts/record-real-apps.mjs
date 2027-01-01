// Records the test suites of real GitHub Apps and tools, without changing them.
//
//   pnpm build && pnpm case-study                 compare with the saved results
//   pnpm build && pnpm case-study --update        save new results
//   pnpm build && pnpm case-study --only wip/app  one project
//
// This clones and runs other people's code. Lifecycle scripts stay off and no
// credential reaches it, but it is not a sandbox. Use a container if you care.

import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";

import {
  portableEnvironment,
  portableTemporaryAcceptanceEnvironment,
  run,
} from "./lib/process.mjs";
import { projectRoot } from "./lib/project.mjs";

const cli = join(projectRoot, "dist", "cli", "bin.js");
const resultsPath = join(projectRoot, "case-studies", "results.json");
const { only, update } = parseArguments(process.argv.slice(2));

const projects = JSON.parse(
  await readFile(join(projectRoot, "case-studies", "projects.json"), "utf8"),
).filter(({ name }) => only === null || name === only);
if (projects.length === 0) {
  throw new Error(`No project is called ${only}.`);
}

const saved = update && only === null ? [] : JSON.parse(await readFile(resultsPath, "utf8"));
const workspace = await mkdtemp(join(tmpdir(), "granttrace-real-apps-"));
let failures = 0;
try {
  const outcomes = await inPairs(projects, recordProject);
  const results = [];
  for (const [index, outcome] of outcomes.entries()) {
    const { name } = projects[index];
    if (outcome.status === "rejected") {
      failures += 1;
      console.error(`FAIL  ${name}\n${String(outcome.reason?.message).slice(-2_000)}`);
      continue;
    }
    results.push(outcome.value);
    const expected = saved.find((result) => result.name === name);
    const same = isDeepStrictEqual(
      projects[index].randomRequestCount && expected !== undefined
        ? { ...expected, requests: outcome.value.requests }
        : expected,
      outcome.value,
    );
    if (!same && !update) {
      failures += 1;
    }
    console.log(`${same ? "same" : update ? "saved" : "DIFF"}  ${summarize(outcome.value)}`);
  }
  if (update && failures === 0) {
    const merged = [
      ...saved.filter(({ name }) => !results.some((result) => result.name === name)),
      ...results,
    ].sort((left, right) => (left.name < right.name ? -1 : 1));
    await writeFile(resultsPath, `${JSON.stringify(merged, null, 2)}\n`, "utf8");
  }
} finally {
  await rm(workspace, { recursive: true, force: true });
}
process.exitCode = failures === 0 ? 0 : 1;

/** Two at a time, each deleted when done. Together they need several GB. */
async function inPairs(items, task) {
  const outcomes = [];
  const queue = [...items.entries()];
  const worker = async () => {
    for (let next = queue.shift(); next !== undefined; next = queue.shift()) {
      const [index, item] = next;
      const directory = join(workspace, item.name.replace("/", "-"));
      [outcomes[index]] = await Promise.allSettled([task(item, directory)]);
      await rm(directory, { recursive: true, force: true });
    }
  };
  await Promise.all([worker(), worker()]);
  return outcomes;
}

async function recordProject(project, root) {
  const directory = join(root, "source");
  const home = join(root, "home");
  await mkdir(directory, { recursive: true });
  await mkdir(home);
  const environment = portableEnvironment({
    HOME: home,
    YARN_ENABLE_SCRIPTS: "0",
  });
  const execute = ([command, ...args], expectedExitCodes) =>
    run(command, args, {
      cwd: directory,
      environment,
      expectedExitCodes,
      outputLimit: 64 * 1024 * 1024,
    });
  const granttrace = (args, expectedExitCodes) =>
    execute([process.execPath, cli, ...args], expectedExitCodes);

  await execute(["git", "init", "--quiet"]);
  await execute(["git", "fetch", "--quiet", "--depth=1", `https://github.com/${project.name}.git`, project.commit]);
  await execute(["git", "checkout", "--quiet", "FETCH_HEAD"]);
  await execute(project.install);
  if (project.build !== undefined) {
    await execute(project.build);
  }

  const recording = await granttrace([
    "record", "suite", "--no-review", ...(project.options ?? []),
    "--", ...project.test,
  ]);
  const requests = Number(/^ {2}(\d+) GitHub requests?$/mu.exec(recording.stdout)?.[1]);
  await run(process.execPath, [cli, "check", "--accept", "--allow-unknown"], {
    cwd: directory,
    environment: portableTemporaryAcceptanceEnvironment(environment),
  });
  const contract = JSON.parse(
    await readFile(join(directory, "granttrace.lock.json"), "utf8"),
  );

  return {
    name: project.name,
    commit: project.commit,
    requests,
    routes: contract.routes.map(({ method, template }) => `${method} ${template}`),
    permissions: contract.selectedPermissions,
    unaccounted: contract.unknowns.map(({ finding, method, template }) => ({
      finding,
      method,
      template,
    })),
    ...(project.manifest === undefined
      ? {}
      : { audit: await auditManifest(granttrace, project.manifest) }),
  };
}

async function auditManifest(granttrace, manifest) {
  const { stdout } = await granttrace(["audit", manifest, "--format", "json"], [0, 6]);
  return JSON.parse(stdout).findings.map(
    ({ permission, verdict, granted, needed }) => ({
      permission,
      verdict,
      granted,
      needed,
    }),
  );
}

function summarize({ name, requests, routes, permissions, unaccounted }) {
  const access = Object.entries(permissions)
    .map(([permission, level]) => `${permission}: ${level}`)
    .join(", ");
  return `${name}  ${requests} requests, ${routes.length} routes, ${unaccounted.length} unaccounted  ${access}`;
}

function parseArguments(args) {
  const update = args.includes("--update");
  const index = args.indexOf("--only");
  const only = index === -1 ? null : args[index + 1];
  const known = (update ? 1 : 0) + (index === -1 ? 0 : 2);
  if (args.length !== known || only === undefined) {
    throw new Error("Usage: pnpm case-study [--update] [--only <owner/repo>]");
  }
  return { only, update };
}
