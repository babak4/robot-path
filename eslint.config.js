import js from "@eslint/js";
import tseslint from "typescript-eslint";
import globals from "globals";
import prettier from "eslint-config-prettier";

const noMap = "src/lang and src/progress must not import from src/ui or src/render.";
const noLibrary = "src/lang and src/progress must not use the interface library.";

// no-restricted-imports does not see import(), so match those by their path,
// given as a string or a template. \x2F is "/", which a selector regex cannot hold.
function dynamicImport(path, message) {
  return [`Literal[value=/${path}/]`, `TemplateLiteral > TemplateElement[value.raw=/${path}/]`].map(
    (node) => ({ selector: `ImportExpression > ${node}`, message }),
  );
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
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.strict,
  {
    languageOptions: { globals: { ...globals.browser, ...globals.node } },
  },
  {
    // src/lang and src/progress must not depend on the interface or the map.
    files: ["src/lang/**", "src/progress/**"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: ["**/ui", "**/ui/**", "**/render", "**/render/**"],
              message: noMap,
            },
            {
              group: ["preact", "preact/*"],
              message: noLibrary,
            },
          ],
        },
      ],
      "no-restricted-syntax": [
        "error",
        ...dynamicImport("(^|\\x2F)(ui|render)(\\x2F|$)", noMap),
        ...dynamicImport("^preact(\\x2F|$)", noLibrary),
      ],
    },
  },
  prettier,
);
