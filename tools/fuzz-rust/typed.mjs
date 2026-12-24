// The language of levels 1 to 3: u8 and usize with as, text, conversion, tuples and
// arrays. Sums of written numbers that overflow and indexes past the end are written now
// and then, for rustc's arithmetic_overflow and unconditional_panic.

const WORDS = ["", "FERRO", " 97 ", "-7", "é🤖", 'a \\"b\\"', "x\\ny"];
const TUPLE = "(i32, i32)";
const ARRAY = "[u32; 3]";

const text = (g) => `"${g.pick(WORDS)}"`;

// A variable of the type, by name, for where only a name will do.
const named = (g, type) => g.find((candidate) => candidate.type === type)?.name;

function small(g) {
  const size = g.random();
  if (size < 0.95) return String(g.int(10));
  return g.pick(["200", "255", "256", "300", "5u8"]);
}

function literal(g, type) {
  if (type === "u8") return small(g);
  if (type === "usize") return g.pick(["0", "1", "2", "3", "7usize"]);
  if (type === "&str") return text(g);
  if (type === "String") return g.pick([`String::from(${text(g)})`, "String::new()", "receive()"]);
  if (type === TUPLE) return g.pick(["locate()", "(1, -2)", "(4, 3)"]);
  if (type === ARRAY) return g.pick(["[88, 91, 97]", "[7; 3]", "[1, 2, 3]"]);
  return "()";
}

function values(g, type, depth) {
  const value = (wanted) => g.value(wanted, depth + 1);
  const ways = [];
  if (type === "u8") {
    ways.push(
      () => `${g.int(10)} + ${g.int(10)}`,
      () => `${g.operand("u32", depth + 1)} as u8`,
      () => `${g.pick(["250", "128", "2"])} ${g.pick(["+", "*", "-"])} ${g.pick(["10", "2", "3"])}`,
    );
    const variable = named(g, "u8");
    if (variable) ways.push(() => `${variable} ${g.pick(["+", "/", "%"])} ${1 + g.int(5)}`);
  }
  if (type === "usize") {
    const array = named(g, ARRAY);
    const words = named(g, "String") ?? named(g, "&str");
    if (array) ways.push(() => `${array}.len()`);
    if (words) ways.push(() => `${words}.len()`);
    ways.push(() => `${g.operand("u32", depth + 1)} as usize`);
  }
  if (type === "u32") {
    ways.push(() => `${g.operand("u8", depth + 1)} as u32`);
    const array = named(g, ARRAY);
    if (array) ways.push(() => `${array}[${g.chance(0.1) ? "3" : String(g.int(3))}]`);
    const words = named(g, "String") ?? named(g, "&str");
    if (words) ways.push(() => `${words}.trim().parse::<u32>().unwrap()`);
  }
  if (type === "i32") {
    const pair = named(g, TUPLE);
    if (pair) ways.push(() => `${pair}.${g.int(2)}`);
  }
  if (type === "bool") {
    const words = named(g, "String");
    if (words) ways.push(() => `${words} ${g.pick(["==", "!="])} ${text(g)}`);
  }
  if (type === "String") {
    ways.push(() => `String::from(${value("&str")}) + ${value("&str")}`);
    const words = named(g, "String");
    if (words)
      ways.push(
        () => `${words}.clone()`,
        () => `${words} + ${text(g)}`,
      );
    const borrowed = named(g, "&str");
    if (borrowed) ways.push(() => `${borrowed}.to_string()`);
  }
  if (type === "&str") {
    const words = named(g, "String");
    if (words)
      ways.push(
        () => `${words}.trim()`,
        () => `&${words}`,
      );
  }
  if (type === TUPLE) ways.push(() => `(${value("i32")}, ${value("i32")})`);
  if (type === ARRAY) ways.push(() => `[${value("u32")}, ${value("u32")}, ${value("u32")}]`);
  return ways;
}

const TYPES = ["u8", "usize", "String", "&str", TUPLE, ARRAY];

function declaration(g, depth) {
  const type = g.pick(TYPES);
  const name = g.pick(["range", "sign", "words", "pair", "f", "i"]);
  const mutable = g.chance(0.5);
  const value = g.value(type, depth);
  g.declare(name, type, { mutable });
  const annotation = g.chance(0.4) ? `: ${type}` : "";
  return `let ${mutable ? "mut " : ""}${name}${annotation} = ${value};`;
}

function statements(g, depth) {
  const value = (wanted) => g.value(wanted, depth);
  const declare = () => declaration(g, depth);
  const ways = [
    declare,
    declare,
    declare,
    () => `set_range(${value("u8")});`,
    () => `send(${value("&str")});`,
    () => `send_position(${value(TUPLE)});`,
    () => `tune(${value("u32")});`,
  ];
  const words = named(g, "String");
  if (words) {
    ways.push(
      () => `${words}.push_str(${value("&str")});`,
      () => `send(&${words});`,
    );
  }
  const array = named(g, ARRAY);
  if (array) {
    ways.push(() => `${array}[${g.chance(0.1) ? "3" : String(g.int(3))}] = ${value("u32")};`);
    ways.push(() => {
      const name = g.pick(["v", "f"]);
      return g.scoped(() => {
        g.declare(name, "u32");
        return `for ${name} in ${array} {\n  tune(${name});\n}`;
      });
    });
  }
  const pair = named(g, TUPLE);
  if (pair) {
    ways.push(() => {
      const [x, y] = g.pick([
        ["x", "y"],
        ["a", "b"],
      ]);
      g.declare(x, "i32");
      g.declare(y, "i32");
      return `let (${x}, ${y}) = ${pair};`;
    });
  }
  // One way among the others, so that the older features are still written as often.
  return [() => g.pick(ways)()];
}

export const typed = {
  literals: TYPES,
  literal,
  values,
  statements,
};
