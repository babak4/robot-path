import { braces } from "./writer.mjs";

// Traps for the check on fixed values. A function that nobody calls holds a variable that
// starts at 0, and sums that overflow or divide by zero only while rustc still knows that
// it is 0. rustc reads every function, so it then rejects the program. Loops, jumps and
// changes that no run can reach are what may mislead us about what rustc knows.
function trap(g) {
  const change = () => g.pick(["z = 1;", "z += 1;", "z = z + 1;"]);
  const test = () => g.pick(["c", "c", "c", "!c", "true", "false", "z > 0"]);
  const jump = (inLoop) => g.pick(inLoop ? ["break", "break", "continue", "return"] : ["return"]);
  const block = (depth, inLoop) => {
    const lines = [];
    for (let left = 1 + g.int(3); left > 0; left--) lines.push(part(depth + 1, inLoop));
    return braces(lines);
  };
  const part = (depth, inLoop) => {
    const plain = [
      change,
      () => g.pick(["walk(z - 1);", "walk(6 / z);"]),
      () => `${jump(inLoop)};`,
      () => `${g.chance(0.2) ? "loop {}" : `${jump(inLoop)};`}\n${change()}`,
    ];
    if (depth > 2 || g.chance(0.5)) return g.pick(plain)();
    const nested = [
      () => `if ${test()} ${block(depth, inLoop)}`,
      () => `if ${test()} ${block(depth, inLoop)} else ${block(depth, inLoop)}`,
      () => `loop ${block(depth, true)}`,
      () => `while ${test()} ${block(depth, true)}`,
      () => `for i in 0..3 ${block(depth, true)}`,
      // Jumps in the middle of an expression.
      () => `let a = (${jump(inLoop)}) ${g.pick(["||", "&&"])} { ${change()} true };`,
      () => `let a = ${test()} || { ${jump(inLoop)}; ${change()} true };`,
      () => `walk({ ${jump(inLoop)}; ${change()} 1 });`,
      () => `for i in 0..(${jump(inLoop)}) ${g.chance(0.5) ? "{}" : `{ ${change()} }`}`,
      () => `if (${jump(inLoop)}) { ${change()} }`,
      () => `z ${g.pick(["=", "+="])} { ${jump(inLoop)}; 1 };`,
    ];
    return g.pick(nested)();
  };
  const lines = ["let mut z: u32 = 0;"];
  for (let left = 1 + g.int(2); left > 0; left--) lines.push(part(0, false));
  if (g.chance(0.7)) lines.push("walk(z - 1);");
  return `fn trap(c: bool) ${braces(lines)}`;
}

export const traps = {
  // Few of these, as the interpreter does not judge most of them.
  items: (g) => (g.chance(0.02) ? [trap(g)] : []),
};
