import { lines } from "./changes.mjs";
import { braces, bracketed, NUMBERS } from "./writer.mjs";

// Blocks, ifs, loops and jumps.

export const condition = (g, depth) => bracketed(g.value("bool", depth + 1));

function branches(g, depth, type, needsElse) {
  let text = `if ${condition(g, depth)} ${g.block(depth + 1, type)}`;
  while (g.chance(0.15)) {
    text += ` else if ${condition(g, depth)} ${g.block(depth + 1, type)}`;
  }
  if (needsElse || g.chance(0.4)) text += ` else ${g.block(depth + 1, type)}`;
  return text;
}

// A loop with a counter that only the loop itself changes, so that it comes to an end.
function counted(g, depth, endless) {
  const name = `k${++g.made}`;
  g.declare(name, "u32", { mutable: true, locked: true });
  const turns = 1 + g.int(3);
  const body = g.scoped(() => g.inLoop(() => g.statements(depth + 1, 2)));
  const start = `let mut ${name} = 0;\n`;
  // The counter goes up first, so that a continue cannot miss it.
  if (!endless) return `${start}while ${name} < ${turns} ${braces([`${name} += 1;`, ...body])}`;
  const leave = `if ${name} > ${turns} {\n  break;\n}`;
  return `${start}loop ${braces([`${name} += 1;`, leave, ...body])}`;
}

function range(g, depth) {
  const type = g.pick(NUMBERS);
  const end = (most) => {
    if (g.chance(0.6)) return String(g.int(most));
    return `${g.operand(type, depth + 2)} % ${most}`;
  };
  const [from, sign, to] = [end(3), g.pick(["..", "..="]), end(5)];
  const name = `i${++g.made}`;
  const body = g.scoped(() => {
    g.declare(name, type);
    return g.inLoop(() => g.block(depth + 1));
  });
  return `for ${name} in ${from}${sign}${to} ${body}`;
}

export const control = {
  values(g, type, depth) {
    const choose = () => branches(g, depth, type, true);
    const ways = [choose, choose, () => g.block(depth + 1, type)];
    if (type === "()") {
      ways.push(() => `loop ${g.inLoop(() => braces([...g.statements(depth + 1, 1), "break;"]))}`);
      ways.push(
        () => range(g, depth),
        () => branches(g, depth, type, false),
      );
    }
    // Now and then a value that never arrives.
    if (g.chance(g.stray ? 0.1 : 0.005)) {
      const jump = () => g.jump(depth).slice(0, -1);
      ways.push(
        jump,
        () => `(${jump()})`,
        () => `loop ${g.inLoop(() => g.block(depth + 1))}`,
      );
    }
    return ways;
  },
  statements(g, depth) {
    const branch = () => branches(g, depth, "()", false);
    const jump = () => {
      // An endless loop leaves what follows it as much out of reach as a jump does.
      const jumping = [g.chance(0.04) ? "loop {}" : g.jump(depth), ...g.leftovers(depth)];
      if (!g.stray || g.chance(0.7)) return `if ${condition(g, depth)} ${braces(jumping)}`;
      return jumping.join("\n");
    };
    if (depth > 2) return g.loops > 0 ? [jump] : [];
    const loop = () => counted(g, depth, g.chance(0.4));
    const once = () => {
      const test = condition(g, depth);
      const body = g.inLoop(() => braces([...g.statements(depth + 1, 1), "break;"]));
      return `while ${test} ${body}`;
    };
    // Now and then a loop that may never end, up to the tick limit.
    const forever = () => {
      const head = g.chance(0.5) ? "loop" : `while ${condition(g, depth)}`;
      const text = `${head} ${g.inLoop(() => g.block(depth + 1))}`;
      // What follows an endless "loop" is out of reach, unless it stays behind an if.
      if (head !== "loop" || g.stray) return text;
      return `if ${condition(g, depth)} ${braces([text])}`;
    };
    const ways = [branch, branch, branch, loop, loop, () => range(g, depth), () => range(g, depth)];
    ways.push(once, () => g.block(depth + 1), jump);
    if (g.chance(0.15)) ways.push(forever);
    if (g.loops > 0) ways.push(jump, jump);
    return ways;
  },
};

// A return added behind an if, which leaves what follows it in reach.
control.changes = [
  lines((g, all, at) => all.splice(at, 0, g.pick(["if true { return; }", "if x { return 1; }"]))),
];
