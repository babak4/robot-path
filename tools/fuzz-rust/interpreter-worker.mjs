// Runs the interpreter in a thread of its own, so that the fuzzer can give up on a
// program that never comes back.
import { parentPort } from "node:worker_threads";
import { load } from "../verify-rust/rustc.mjs";

const lang = await load("src/lang/index.ts");
const { commands, cloneable } = await load("lang-corpus/commands.ts");

parentPort.on("message", (source) => {
  try {
    parentPort.postMessage({ result: lang.run(source, commands, { cloneable }) });
  } catch (error) {
    parentPort.postMessage({ crash: error.stack });
  }
});
parentPort.postMessage("ready");
