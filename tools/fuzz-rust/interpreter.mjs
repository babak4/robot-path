// The interpreter, one program at a time and with a time limit.
import { Worker } from "node:worker_threads";

// Far longer than any program needs.
const LIMIT_MS = 5_000;

export function startInterpreter(limit = LIMIT_MS) {
  let worker = null;
  let last = Promise.resolve();

  const nextMessage = (from) =>
    new Promise((done, fail) => {
      from.once("message", done);
      from.once("error", fail);
    });

  const start = async () => {
    worker = new Worker(new URL("./interpreter-worker.mjs", import.meta.url));
    await nextMessage(worker);
  };

  const stop = async () => {
    await worker?.terminate();
    worker = null;
  };

  // Gives { result }, { crash } with its stack, or { hung: true }.
  const ask = async (source) => {
    if (!worker) await start();
    const answer = nextMessage(worker);
    worker.postMessage(source);
    let timer;
    const late = new Promise((done) => {
      timer = setTimeout(done, limit, { hung: true });
    });
    const first = await Promise.race([answer, late]);
    clearTimeout(timer);
    if (first.hung) await stop();
    else worker.removeAllListeners("error");
    return first;
  };

  return {
    run(source) {
      const answer = last.then(() => ask(source));
      last = answer.catch(() => {});
      return answer;
    },
    stop,
  };
}
