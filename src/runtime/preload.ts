import { loadRecorderConfig } from "../octokit/config.js";
import { Recorder } from "../recorder/recorder.js";
import { installFetchRecorder } from "./fetch-recorder.js";
import { installHttpRecorder } from "./http-recorder.js";
import { installOctokitHook } from "./octokit-hook.js";

const config = loadRecorderConfig(process.env);
if (config !== null) {
  const recorder = new Recorder(config);
  installFetchRecorder(config, globalThis, recorder);
  installHttpRecorder(recorder);
  installOctokitHook(recorder);
}
