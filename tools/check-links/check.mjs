// Opens every link in the game, and checks that the page answers and has the section after
// the "#". It needs the network, so it is not part of npm run check.
import { readFileSync } from "node:fs";
import { load } from "../verify-rust/rustc.mjs";

const { steps } = await load("src/steps/index.ts");
const { levels, PLAYGROUND_URL } = await load("src/steps/levels.ts");
const { setUp, share } = await load("src/steps/checklists.ts");

const where = new Map();
const add = (url, place) => where.set(url, [...(where.get(url) ?? []), place]);
for (const step of steps) add(step.docsUrl, `step ${step.id}`);
for (const level of levels) add(level.docsUrl, `level ${level.level}`);
add(PLAYGROUND_URL, "Playground");
const inText = (text) => text.match(/https:\/\/[^\s"'`<>)]*[^\s"'`<>).,]/g) ?? [];
for (const url of inText(JSON.stringify([setUp, share]))) add(url, "checklists");
for (const url of inText(readFileSync("src/ui/EndingScreen.tsx", "utf8"))) add(url, "ending");

const pages = new Map();
async function open(page) {
  for (let attempt = 1; ; attempt++) {
    try {
      const reply = await fetch(page, { signal: AbortSignal.timeout(20_000) });
      if (reply.status < 500 || attempt === 3)
        return { status: reply.status, text: await reply.text() };
    } catch (error) {
      if (attempt === 3) return { status: 0, text: "", problem: String(error) };
    }
    await new Promise((done) => setTimeout(done, attempt * 2000));
  }
}

const problems = [];
for (const [url, places] of where) {
  const [page, section] = url.split("#");
  if (!pages.has(page)) pages.set(page, await open(page));
  const { status, text, problem } = pages.get(page);
  let wrong = null;
  if (status !== 200) wrong = problem ?? `the page answered ${status}`;
  else if (section && !text.includes(`id="${section}"`))
    wrong = `the page has no section #${section}`;
  if (wrong) problems.push(`${url}\n  used by ${places.join(", ")}: ${wrong}`);
}
if (problems.length > 0) {
  console.error(problems.join("\n"));
  process.exit(1);
}
console.log(`${where.size} links on ${pages.size} pages. All open, and have their sections.`);
