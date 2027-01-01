import { describe, expect, it } from "vitest";

import { styleCliOutput } from "../../src/cli/context.js";

const green = "\u001b[32m";
const red = "\u001b[31m";
const yellow = "\u001b[33m";
const bold = "\u001b[1m";
const reset = "\u001b[0m";

describe("interactive CLI styling", () => {
  it.each([
    ["GrantTrace check passed", bold + green],
    ["GrantTrace initialized", bold + green],
    ["GrantTrace is ready for local recording", bold + green],
    ["GrantTrace check blocked", bold + red],
    ["GrantTrace record timed out", bold + red],
    ["GrantTrace contract review required", bold + yellow],
    ["GrantTrace audit: changes required", bold + yellow],
    ["Permissions", bold],
    ["  granttrace check --accept", bold],
    ["  + issues: write", green],
    ["  ~ issues: read -> write", yellow],
    ["  - issues: write  no longer observed", red],
  ])("styles %s", (line, style) => {
    expect(styleCliOutput(line)).toBe(`${style}${line}${reset}`);
  });

  it.each(["", "  issues: write", "Plain prose, with a full stop."])(
    "leaves %j alone",
    (line) => {
      expect(styleCliOutput(line)).toBe(line);
    },
  );
});
