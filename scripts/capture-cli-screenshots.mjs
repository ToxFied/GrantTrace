// Runs the real CLI against a mocked GitHub and renders what it printed.
// Needs rsvg-convert (librsvg).

import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { styleCliOutput } from "../dist/cli/context.js";
import { runCli } from "../dist/cli/main.js";
import { portableTemporaryAcceptanceEnvironment } from "./lib/process.mjs";
import { projectRoot } from "./lib/project.mjs";

const APP_YML = `default_events:
  - issue_comment
default_permissions:
  checks: read
  contents: write
  issues: write
  metadata: read
`;
const COLORS = {
  31: "#ff7b72",
  32: "#56d364",
  33: "#ffd33d",
};
const COLUMN_WIDTH = 10.25;
const LINE_HEIGHT = 25;
const PADDING = 32;

const assets = join(projectRoot, "website", "public", "cli");
const project = await mkdtemp(join(tmpdir(), "granttrace-screenshots-"));
const scenario = join(projectRoot, "test", "fixtures", "clients", "triage-issue.mjs");
const record = ["record", "triage", "--", process.execPath, scenario];

try {
  await mkdir(assets, { recursive: true });
  await writeFile(join(project, "app.yml"), APP_YML);
  await capture("01-record", "granttrace record triage -- npm test", 0, record);
  await capture("03-audit", "granttrace audit app.yml", 6, ["audit", "app.yml"]);
  await granttrace([...record, "--commit-labels"], 6);
  await capture("02-check", "granttrace check", 6, ["check"]);
} finally {
  await rm(project, { recursive: true, force: true });
}

async function capture(name, command, exitCode, args) {
  const output = await granttrace(args, exitCode);
  const lines = [`\u001b[1m$ ${command}\u001b[0m`, "", ...styleCliOutput(output.trim()).split("\n")];
  const svg = join(project, `${name}.svg`);
  await writeFile(svg, terminalSvg(lines));
  execFileSync("rsvg-convert", ["--zoom", "2", "-o", join(assets, `${name}.png`), svg]);
}

/** Accepts the first contract, as a person would, and declines later ones. */
async function granttrace(args, expectedExitCode) {
  let output = "";
  const stream = {
    write(value) {
      output += value;
      return true;
    },
  };
  const exitCode = await runCli(args, {
    cwd: project,
    environment: portableTemporaryAcceptanceEnvironment(),
    stdout: stream,
    stderr: stream,
    confirm: async (question) => {
      output += `${question}${expectedExitCode === 0 ? "y" : "n"}\n\n`;
      return expectedExitCode === 0;
    },
  });
  if (exitCode !== expectedExitCode) {
    throw new Error(`${args[0]} exited ${exitCode}, not ${expectedExitCode}.\n${output}`);
  }
  return output;
}

/** Each line is plain or wholly styled, which is all styleCliOutput produces. */
function terminalSvg(lines) {
  const parsed = lines.map((line) => {
    const match = /^((?:\u001b\[\d+m)+)(.*)\u001b\[0m$/u.exec(line);
    const codes = [...(match?.[1] ?? "").matchAll(/\d+/gu)].map(Number);
    return { codes, text: match?.[2] ?? line };
  });
  const columns = Math.max(...parsed.map(({ text }) => text.length));
  const width = Math.ceil(columns * COLUMN_WIDTH + PADDING * 2);
  const height = parsed.length * LINE_HEIGHT + PADDING * 2 - 8;
  const text = parsed.map(({ codes, text }, index) => {
    const fill = COLORS[codes.find((code) => code in COLORS)] ?? "#ffffff";
    const weight = codes.includes(1) ? 700 : 400;
    const opacity = codes.includes(2) ? 0.65 : 1;
    return `<text xml:space="preserve" x="${PADDING}" y="${PADDING + 16 + index * LINE_HEIGHT}" fill="${fill}" font-weight="${weight}" opacity="${opacity}">${escapeXml(text)}</text>`;
  });
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">
  <style>text { font-family: Menlo, 'DejaVu Sans Mono', monospace; font-size: 17px; }</style>
  <rect width="${width}" height="${height}" fill="#000000"/>
  ${text.join("\n  ")}
</svg>`;
}

function escapeXml(value) {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
}
