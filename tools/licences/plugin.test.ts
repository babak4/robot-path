import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { build } from "vite";
import { afterEach, describe, expect, it } from "vitest";
import { commentSafe, licences, licenceText } from "./plugin";

const made: string[] = [];
afterEach(() => made.splice(0).forEach((dir) => rmSync(dir, { recursive: true, force: true })));

const mit = (holder: string) =>
  `MIT License\n\nCopyright (c) ${holder}\n\nPermission is hereby granted, free of charge.\n`;

const font = (name: string) => ({
  [`node_modules/@fontsource/${name}/LICENSE`]: `Copyright 2014 The ${name} Authors\n\nOFL text.\n`,
});

// A tiny project that imports one package, built as the game is. extra adds or replaces files.
async function buildPage(extra: Record<string, string>): Promise<string> {
  const root = mkdtempSync(join(tmpdir(), "licences-"));
  made.push(root);
  const files = {
    "index.html": '<html><body><script type="module" src="/main.js"></script></body></html>',
    "main.js": 'import { hello } from "used";\nhello();\n',
    "node_modules/used/package.json": '{ "name": "used", "main": "index.js" }',
    "node_modules/used/index.js": "export const hello = () => console.log(1);\n",
    "node_modules/unused/index.js": "export const no = 1;\n",
    ...font("nunito"),
    ...font("fira-code"),
    ...extra,
  };
  for (const [name, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, name)), { recursive: true });
    writeFileSync(join(root, name), text);
  }
  const result = await build({
    root,
    configFile: false,
    logLevel: "silent",
    plugins: [licences()],
    build: { write: false, modulePreload: { polyfill: false } },
  });
  const outputs = [result].flat().flatMap((one) => ("output" in one ? one.output : []));
  const page = outputs.find((file) => file.fileName === "index.html");
  return page?.type === "asset" ? String(page.source) : "";
}

describe("the licence plugin", () => {
  it("names what is bundled and the fonts, and nothing else", async () => {
    const page = await buildPage({ "node_modules/used/LICENSE": mit("2020 Ada") });
    const comment = /<!--(.*?)-->\s*<\/body>/s.exec(page)?.[1] ?? "";
    for (const part of [
      "used\nCopyright (c) 2020 Ada",
      "@fontsource/nunito\nCopyright 2014 The nunito Authors",
      "@fontsource/fira-code\nCopyright 2014 The fira-code Authors",
      "Permission is hereby granted",
      "OFL text.",
    ]) {
      expect(comment).toContain(part);
    }
    expect(comment).not.toContain("unused");
  });

  it("stops the build when a bundled package has no licence file", async () => {
    await expect(buildPage({})).rejects.toThrow(/no licence file.*used/i);
  });
});

describe("licenceText", () => {
  it("writes a shared licence once, keeping every copyright line", () => {
    const text = licenceText([
      { name: "one", licence: mit("2018 Ada") },
      { name: "two", licence: mit("2019 Grace") },
      { name: "three", licence: "Copyright 2020 Alan\n\nAnother licence.\n" },
    ]);
    expect(text.split("Permission is hereby granted")).toHaveLength(2);
    expect(text).toContain("one\nCopyright (c) 2018 Ada");
    expect(text).toContain("two\nCopyright (c) 2019 Grace");
    expect(text).toContain("three\nCopyright 2020 Alan");
    expect(text).toContain("Another licence.");
  });

  it("keeps a line of the licence itself that starts with the word copyright", () => {
    const licence = "Copyright 2020 Alan\n\nThe\ncopyright holders may not do this.\n";
    expect(licenceText([{ name: "one", licence }])).toContain("copyright holders may not do this.");
  });
});

describe("commentSafe", () => {
  it.each(["a --> b", "a --!> b", "<!-- a", "<!--> a", "a ---> b"])("defuses %j", (text) => {
    expect(commentSafe(text)).not.toMatch(/-->|--!>|<!--/);
  });

  it("leaves ordinary text alone", () => {
    const text = "-----\n<ada@example.com> -- as is";
    expect(commentSafe(text)).toBe(text);
  });
});
