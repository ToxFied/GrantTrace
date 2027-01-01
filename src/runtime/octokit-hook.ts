import { readFileSync } from "node:fs";
import * as nodeModule from "node:module";
import { fileURLToPath } from "node:url";
import vm from "node:vm";

import type { Recorder } from "../recorder/recorder.js";
import { recordFetch } from "./fetch-recorder.js";
import { parseRequestUrl } from "./route.js";

type Fetch = typeof globalThis.fetch;
type CompileModule = (
  this: unknown,
  source: unknown,
  filename: string,
  ...rest: unknown[]
) => unknown;

const WRAPPER = Symbol.for("granttrace.recordFetch");
const OCTOKIT_REQUEST = /[/\\]@octokit[/\\]request[/\\]dist-[a-z]+[/\\]/u;
const VM_COMPILERS = [
  "Script",
  "SourceTextModule",
  "compileFunction",
  "runInThisContext",
];
const FETCH_CALL = /\bfetch\((\s*requestOptions\.url,)/gu;

/**
 * A test that replaces `globalThis.fetch`, or passes `request: { fetch }`,
 * never reaches the recorder's own fetch. Octokit always makes its call from
 * one line in @octokit/request, so this wraps whichever fetch arrives there.
 *
 * If a release moves that line, nothing is rewritten and the other recorders
 * still apply.
 */
export function installOctokitHook(recorder: Recorder): void {
  const wrapped = new WeakMap<Fetch, Fetch>();
  // Jest gives each test file its own globals but copies `process` into them.
  Object.defineProperty(process, WRAPPER, {
    value: (original: Fetch): Fetch => {
      const existing = wrapped.get(original);
      if (existing !== undefined) {
        return existing;
      }
      const recording = recordFetch(recorder, original, (input) =>
        recorder.skip(parseRequestUrl(input)),
      );
      wrapped.set(original, recording);
      return recording;
    },
  });

  hookNodeLoader();
  hookModuleCompile();
  hookVm();
}

function hookNodeLoader(): void {
  nodeModule.registerHooks?.({
    load(url, context, nextLoad) {
      const loaded = nextLoad(url, context);
      if (!OCTOKIT_REQUEST.test(url)) {
        return loaded;
      }
      const source =
        loaded.source === undefined || loaded.source === null
          ? readFileSync(fileURLToPath(url), "utf8")
          : typeof loaded.source === "string"
            ? loaded.source
            : Buffer.from(loaded.source as Uint8Array).toString("utf8");
      return { ...loaded, source: instrumentOctokitRequest(source) };
    },
  });
}

/**
 * tsx and similar loaders turn Octokit into CommonJS themselves and hand the
 * result to `_compile`, past any load hook.
 */
function hookModuleCompile(): void {
  const { prototype } = nodeModule.Module as unknown as {
    prototype: { _compile?: CompileModule };
  };
  const compile = prototype._compile;
  if (compile === undefined) {
    return;
  }
  prototype._compile = function (source, filename, ...rest) {
    return compile.call(this, instrument(source, filename), filename, ...rest);
  };
}

/** Jest and Vitest can read files themselves and compile them with one of these. */
function hookVm(): void {
  const target = vm as unknown as Record<string, unknown>;
  for (const name of VM_COMPILERS) {
    const original = target[name];
    if (typeof original === "function") {
      target[name] = new Proxy(original, {
        apply: (compile, self, args) =>
          Reflect.apply(compile, self, instrumentArguments(args)),
        construct: (Compiled, args, newTarget) =>
          Reflect.construct(Compiled, instrumentArguments(args), newTarget),
      });
    }
  }
  nodeModule.syncBuiltinESMExports();
}

function instrumentArguments([source, ...rest]: unknown[]): unknown[] {
  const name = rest
    .filter((value) => typeof value === "object" && value !== null)
    .map((options) =>
      "filename" in options
        ? options.filename
        : "identifier" in options
          ? options.identifier
          : undefined,
    )
    .find((value) => typeof value === "string");
  return [name === undefined ? source : instrument(source, name), ...rest];
}

function instrument(source: unknown, filename: string): unknown {
  return typeof source === "string" && OCTOKIT_REQUEST.test(filename)
    ? instrumentOctokitRequest(source)
    : source;
}

export function instrumentOctokitRequest(source: string): string {
  return source.replaceAll(
    FETCH_CALL,
    (_call, argument: string) =>
      `(process[Symbol.for("granttrace.recordFetch")]?.(fetch) ?? fetch)(${argument}`,
  );
}
