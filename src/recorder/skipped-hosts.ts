import { appendFileSync } from "node:fs";
import { join } from "node:path";

import { compareAscii } from "../deterministic.js";
import { parseApiUrl } from "../runtime/api-url.js";
import { readBoundedRegularFile } from "../security/bounded-file.js";

const FILE = "skipped-hosts";
const MAX_BYTES = 64 * 1024;

/** Only feeds a hint, so a failure here must not disturb the test. */
export function noteSkippedHost(sessionDirectory: string, apiUrl: string): void {
  try {
    appendFileSync(join(sessionDirectory, FILE), `${apiUrl}\n`, { mode: 0o600 });
  } catch {
    // The hint is lost.
  }
}

/** The host that most of the command's processes called, usually the mock. */
export async function readSkippedHost(
  sessionDirectory: string,
): Promise<string | null> {
  try {
    const content = await readBoundedRegularFile(
      join(sessionDirectory, FILE),
      MAX_BYTES,
    );
    const calls = new Map<string, number>();
    for (const line of content.toString("utf8").split("\n")) {
      const host = parseApiUrl(line);
      if (host !== null) {
        calls.set(host, (calls.get(host) ?? 0) + 1);
      }
    }
    const [first] = [...calls].sort(
      ([left, leftCalls], [right, rightCalls]) =>
        rightCalls - leftCalls || compareAscii(left, right),
    );
    return first?.[0] ?? null;
  } catch {
    return null;
  }
}
