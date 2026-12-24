import { it } from "vitest";
import { run } from "./lang";
import { commands } from "../lang-corpus/commands";
it("x", () => {
  for (const src of [
    "let count;count={if true{let b:i32=count;\n}else{}};",
    "let count;count=if true{let b:i32=count;\n}else{};",
    "let count;count=if true{let b:i32=count; 5\n}else{\n};",
    "let count;count={if true{let b:i32=count; 5\n}else{\n}};",
    "let n;\nn = {if true {\n    n = 1;\n    false\n} else {\n    true\n}};",
    "let count;count={if true{count = 1;\n}else{\n}};",
  ]) {
    const r = run(src, commands);
    console.info(
      "OUT",
      JSON.stringify(src),
      JSON.stringify(
        r.kind === "error"
          ? r.diagnostics.map((d) => [d.code, d.span.line, d.span.start, d.span.end, d.message])
          : r.kind === "unsupported"
            ? r.what
            : r.kind,
      ),
    );
  }
});
