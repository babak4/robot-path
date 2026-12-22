import js from "@eslint/js";
import tseslint from "typescript-eslint";
import globals from "globals";
import prettier from "eslint-config-prettier";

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
              message: "src/lang and src/progress must not import from src/ui or src/render.",
            },
            {
              group: ["preact", "preact/*"],
              message: "src/lang and src/progress must not use the interface library.",
            },
          ],
        },
      ],
    },
  },
  prettier,
);
