import js from "@eslint/js";
import tseslint from "typescript-eslint";
import globals from "globals";
import prettier from "eslint-config-prettier";

const noMap = "src/lang and src/progress must not import from src/ui or src/render.";
const noLibrary = "src/lang and src/progress must not use the interface library.";
const pureLang = "src/lang must not import from src/ui, src/render or src/world.";
const pureBlocks = "src/blocks must not import from src/ui, src/render or src/world.";
const noLibraryBlocks = "src/blocks must not use the interface library.";
const pureTerminal = "src/terminal must not import from src/ui, src/render or src/world.";
const noLibraryTerminal = "src/terminal must not use the interface library.";
const pureWorld = "src/world must not import from src/ui or src/render.";

// no-restricted-imports does not see import(), so match those by their path,
// given as a string or a template. \x2F is "/", which a selector regex cannot hold.
function dynamicImport(path, message) {
  return [`Literal[value=/${path}/]`, `TemplateLiteral > TemplateElement[value.raw=/${path}/]`].map(
    (node) => ({ selector: `ImportExpression > ${node}`, message }),
  );
}

// Bans both kinds of import of some folders under src, and of the interface library.
// A later block replaces these rules rather than adding to them.
function boundary(files, folders, message, libraryMessage) {
  const patterns = [{ group: folders.flatMap((f) => [`**/${f}`, `**/${f}/**`]), message }];
  const selectors = dynamicImport(`(^|\\x2F)(${folders.join("|")})(\\x2F|$)`, message);
  if (libraryMessage) {
    patterns.push({ group: ["preact", "preact/*"], message: libraryMessage });
    selectors.push(...dynamicImport("^preact(\\x2F|$)", libraryMessage));
  }
  return {
    files,
    rules: {
      "no-restricted-imports": ["error", { patterns }],
      "no-restricted-syntax": ["error", ...selectors],
    },
  };
}

export default tseslint.config(
  {
    ignores: [
      "dist",
      "coverage",
      "playwright-report",
      "test-results",
      "docs/design",
      ".tessl",
      ".agents",
      ".claude",
      ".cloud-launch",
      ".superpowers",
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.strict,
  {
    languageOptions: { globals: { ...globals.browser, ...globals.node } },
  },
  // src/lang and src/progress must not depend on the interface or the map.
  boundary(["src/progress/**"], ["ui", "render"], noMap, noLibrary),
  boundary(["src/lang/**"], ["ui", "render", "world"], pureLang, noLibrary),
  boundary(["src/world/**"], ["ui", "render"], pureWorld),
  boundary(["src/terminal/**"], ["ui", "render", "world"], pureTerminal, noLibraryTerminal),
  boundary(["src/blocks/**"], ["ui", "render", "world"], pureBlocks, noLibraryBlocks),
  prettier,
);
