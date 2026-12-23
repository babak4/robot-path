// Writes the licences of all that the built page carries into one comment inside it.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { Plugin } from "vite";

// The fonts go in through CSS, so no module of theirs shows up in the bundle.
const FONTS = ["@fontsource/nunito", "@fontsource/fira-code"];
const LICENCE_FILE = /^(licen[cs]e|copying)([-.]|$)/i;
// A line that names who holds a copyright. Every other line is part of the licence.
const COPYRIGHT = /^\s*(copyright\s+(\(c\)|©|\d{4})|\(c\)\s*\d{4}|©)/i;

type Licensed = { name: string; licence: string };

// The folder of the package that a module comes from, or nothing for the game's own files.
// Code that a build tool adds by itself has a made-up id that starts with its name.
function packageFolder(root: string, id: string): string | undefined {
  const tool = /^\0(vite|rolldown)\//.exec(id)?.[1];
  if (tool) return join(root, "node_modules", tool);
  return /^\0?(.*\/node_modules\/(?:@[^/]+\/)?[^/?]+)/.exec(id.replaceAll("\\", "/"))?.[1];
}

function read(folder: string): Licensed {
  const name = folder.slice(folder.lastIndexOf("node_modules/") + "node_modules/".length);
  const files = readdirSync(folder)
    .filter((file) => LICENCE_FILE.test(file))
    .sort();
  if (files.length === 0) {
    throw new Error(`There is no licence file for the bundled package ${name}, in ${folder}.`);
  }
  const licence = files.map((file) => readFileSync(join(folder, file), "utf8")).join("\n\n");
  return { name, licence };
}

// Packages with the same licence share one copy of it. Their copyright lines are all kept.
export function licenceText(packages: Licensed[]): string {
  const shared = new Map<string, { holders: string[]; body: string }>();
  for (const { name, licence } of packages) {
    const lines = licence.split(/\r?\n/);
    const holders = lines.filter((line) => COPYRIGHT.test(line)).map((line) => line.trim());
    const body = lines
      .filter((line) => !COPYRIGHT.test(line))
      .join("\n")
      .replace(/\n{3,}/g, "\n\n")
      .trim();
    const key = body.replace(/\s+/g, " ");
    const group = shared.get(key) ?? { holders: [], body };
    group.holders.push([name, ...holders].join("\n"));
    shared.set(key, group);
  }
  return [...shared.values()]
    .map(({ holders, body }) => `${holders.join("\n\n")}\n\n${body}`)
    .join(`\n\n${"=".repeat(60)}\n\n`);
}

// Nothing inside may end the comment early, or look like the start of another one.
export const commentSafe = (text: string): string =>
  text.replaceAll("<!--", "<! --").replaceAll("-->", "-- >").replaceAll("--!>", "-- !>");

export function licences(): Plugin {
  let root = "";
  return {
    name: "licence-comment",
    apply: "build",
    configResolved(config) {
      root = config.root;
    },
    transformIndexHtml: {
      // The chunks exist by now, and vite-plugin-singlefile has not yet removed them.
      order: "post",
      handler(html, { bundle }) {
        const modules = Object.values(bundle ?? {}).flatMap((file) =>
          file.type === "chunk" ? Object.entries(file.modules) : [],
        );
        // A module of which nothing is left is not in the page.
        const bundled = modules
          .filter(([, module]) => module.renderedLength > 0)
          .flatMap(([id]) => packageFolder(root, id) ?? []);
        const fonts = FONTS.map((font) => join(root, "node_modules", font));
        const folders = [...new Set([...bundled.sort(), ...fonts])];
        const text = commentSafe(licenceText(folders.map(read)));
        const comment = `<!--\nLicences of the code and fonts inside this page.\n\n${text}\n-->`;
        // A function, so that a "$" in a licence is not read as a pattern.
        return html.replace("</body>", () => `${comment}\n</body>`);
      },
    },
  };
}
