import * as nodeModule from "node:module";

/** Without `module.registerHooks`, Octokit calls through a replaced fetch go unseen. */
export const NODE_IS_SUPPORTED =
  typeof nodeModule.registerHooks === "function";

export const NODE_REQUIREMENT = `Node.js 22.15 or newer is required, this is ${process.versions.node}`;
