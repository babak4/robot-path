// The language of level 6: structs and their methods, Vec, Option, if let, a match on an
// Option when match is asked for, and functions with named lifetimes.
import { lines, replace } from "./changes.mjs";
import { condition } from "./control.mjs";
import { braces } from "./writer.mjs";

const TANK = "struct Tank {\n  level: u32,\n  sealed: bool,\n}";
const SHIP = `struct Ship {
  fuel: u32,
  name: String,
  tank: Tank,
  log: Vec<u32>,
  chart: Map,
  spare: Option<u32>,
}`;

const TANK_FNS = {
  level: "fn level(&self) -> u32 { self.level }",
  fill: "fn fill(&mut self, n: u32) { self.level += n % 9; self.sealed = n > 4; }",
  drain: "fn drain(self) -> u32 { self.level }",
  gauge: "fn gauge(&self) -> &u32 { &self.level }",
  gauge_mut: "fn gauge_mut(&mut self) -> &mut u32 { &mut self.level }",
  fuller: "fn fuller(&self, other: &Tank) -> bool { self.level > other.level }",
};
const SHIP_FNS = {
  name: "fn name(&self) -> &String { &self.name }",
  record: "fn record(&mut self, n: u32) { self.log.push(n); }",
  last: "fn last(&self) -> Option<&u32> { self.log.get(0) }",
  entries: "fn entries(&self) -> &Vec<u32> { &self.log }",
  chart: "fn chart(&self) -> &Map { &self.chart }",
  tank_mut: "fn tank_mut(&mut self) -> &mut Tank { &mut self.tank }",
  burn: "fn burn(&mut self, n: u32) -> u32 { self.fuel -= n % (self.fuel % 100 + 1); self.fuel }",
  scrap: "fn scrap(self) -> Map { self.chart }",
  launch: "fn launch(self) { start_engines(self.fuel); }",
};
// Functions of the player's own that take or give what a struct or a list lends.
const HELPERS = {
  longer:
    "fn longer<'a>(a: &'a String, b: &'a String) -> &'a String { if a.len() > b.len() { a } else { b } }",
  head: "fn head<'a>(v: &'a Vec<u32>) -> Option<&'a u32> { v.first() }",
  fuller:
    "fn fuller<'a>(a: &'a Tank, b: &'a Tank) -> &'a Tank { if a.level > b.level { a } else { b } }",
  dial: "fn dial<'a>(t: &'a Tank) -> &'a u32 { &t.level }",
  older: "fn older<'a, 'b>(a: &'a u32, b: &'b u32) -> &'a u32 { walk(*b); a }",
  engine: "fn engine(s: &Ship) -> &Tank { &s.tank }",
  top_up: "fn top_up(t: &mut Tank, n: u32) { t.level += n % 5; }",
  sum: "fn sum(v: &[u32]) -> u32 { let mut all = 0; for n in v { all += *n % 9; } all }",
  roll: "fn roll(v: &[String]) { for name in v { board(name); } }",
  stock: "fn stock(v: &mut Vec<Map>, m: Map) { v.push(m); }",
  scrapped: "fn scrapped(s: Ship) -> u32 { s.fuel }",
  choose: "fn choose(o: Option<u32>) -> u32 { if let Some(n) = o { n } else { 0 } }",
};

const ITEMS = ["u32", "u32", "String", "Map", "Tank"];
const NAMES = {
  Tank: ["tank", "aux"],
  Ship: ["ship", "probe"],
  Vec: ["list", "stack", "crew"],
  Option: ["slot", "found"],
  ref: ["r", "view", "hold"],
  other: ["n", "word", "plan"],
};

const bare = (type) => type.replace(/^&(mut )?/, "");
const isRef = (type) => type.startsWith("&");
const kindOf = (type) => {
  if (isRef(type)) return "ref";
  return NAMES[type.split("<")[0]] ? type.split("<")[0] : "other";
};
const itemOf = (type) => /^(?:Vec|Option)<(.*)>$/.exec(type)?.[1];
const small = (g) => String(g.int(9));
const text = (g) => g.pick(['"a"', '"Ferro"', '""']);

// The variables in sight, the latest of each name.
const seen = (g) => [...new Map(g.variables.map((v) => [v.name, v])).values()];
const has = (g, name) => g.structs?.has(name);

// The places that hold a value of the type: a variable, or a part of one. A reference to
// the type counts too, as a field or a method is reached through it just the same.
function places(g, type, through = true) {
  const found = [];
  for (const variable of seen(g)) {
    const { name } = variable;
    const can = variable.mutable || variable.type.startsWith("&mut ");
    if (variable.type === type || (through && bare(variable.type) === type)) {
      found.push({ name, can, ref: isRef(variable.type), part: false });
    }
    const add = (name, of) => of === type && found.push({ name, can, ref: false, part: true });
    if (bare(variable.type) === "Ship") {
      add(`${name}.fuel`, "u32");
      add(`${name}.name`, "String");
      add(`${name}.tank`, "Tank");
      add(`${name}.tank.level`, "u32");
      add(`${name}.tank.sealed`, "bool");
      add(`${name}.log`, "Vec<u32>");
      add(`${name}.chart`, "Map");
      add(`${name}.spare`, "Option<u32>");
    }
    if (bare(variable.type) === "Tank") {
      add(`${name}.level`, "u32");
      add(`${name}.sealed`, "bool");
    }
    if (bare(variable.type).startsWith("Vec<")) add(`${name}[0]`, itemOf(bare(variable.type)));
  }
  return found;
}

function place(g, type, through = true) {
  const found = places(g, type, through);
  return found.length === 0 ? undefined : g.pick(found);
}

// Only now and then a place that is likely to be refused: a reference to lend again, or a
// part to take out of a struct or a list.
const rarely = (g, found, odd) => found.filter((p) => !odd(p) || g.chance(0.05));

// A variable that holds a value of the type, which may be given away.
function holder(g, type) {
  const found = places(g, type, false).filter((p) => !p.part);
  return found.length === 0 ? undefined : g.pick(found);
}

// A place to change: mostly one that may be changed.
function changed(g, type) {
  const found = places(g, type);
  const can = found.filter((p) => p.can);
  const from = can.length > 0 && g.chance(0.9) ? can : found;
  return from.length === 0 ? undefined : g.pick(from);
}

const lists = (g) =>
  [...new Set(ITEMS)].flatMap((item) => places(g, `Vec<${item}>`).map((p) => ({ ...p, item })));
const oneList = (g) => {
  const found = lists(g);
  return found.length === 0 ? undefined : g.pick(found);
};

function declare(g, type, value, { mutable = g.chance(0.5), annotate = 0.1 } = {}) {
  const name = g.pick(NAMES[kindOf(type)]);
  const note = g.chance(annotate) && !type.includes("&") ? `: ${type}` : "";
  g.declare(name, type, { mutable });
  return `let ${mutable ? "mut " : ""}${name}${note} = ${value};`;
}

// A value of a kind that a list or an Option holds.
function made(g, type, depth) {
  if (type === "u32") return g.value("u32", depth + 2);
  if (type === "String") return g.pick([`String::from(${text(g)})`, "String::new()"]);
  if (type === "Map") return "take_map()";
  const tank = holder(g, "Tank");
  if (tank && g.chance(0.4)) return tank.name;
  return tankValue(g, depth);
}

function tankValue(g, depth) {
  const sealed = g.pick(["true", "false"]);
  return g.pick([
    `Tank::new(${g.value("u32", depth + 2)})`,
    `Tank::new(${small(g)})`,
    `Tank { level: ${g.value("u32", depth + 2)}, sealed: ${sealed} }`,
    `Tank { sealed: ${sealed}, level: ${small(g)} }`,
  ]);
}

function shipValue(g, depth) {
  if (g.chance(0.7)) return `Ship::new(${g.value("u32", depth + 2)})`;
  const tank = holder(g, "Tank")?.name ?? tankValue(g, depth);
  const log = holder(g, "Vec<u32>")?.name ?? "Vec::new()";
  return `Ship { fuel: ${small(g)}, name: String::from(${text(g)}), tank: ${tank}, log: ${log}, chart: take_map(), spare: ${g.pick(["None", "Some(2)"])} }`;
}

function newTank(g, depth) {
  if (g.chance(0.15)) {
    const value = declare(g, "u32", small(g), { mutable: false });
    const name = g.variables.at(-1).name;
    g.declare("level", "u32");
    const tank = declare(g, "Tank", "Tank { level, sealed: true }");
    return `${value}\nlet level = ${name};\n${tank}`;
  }
  return declare(g, "Tank", tankValue(g, depth), { mutable: g.chance(0.6) });
}

const newShip = (g, depth) => declare(g, "Ship", shipValue(g, depth), { mutable: g.chance(0.6) });

function newList(g, depth) {
  if (g.chance(0.12)) return declare(g, "Vec<String>", "crew_list()");
  const item = g.pick(ITEMS);
  const count = g.pick([0, 1, 1, 2, 2, 3]);
  const pushed = Array.from({ length: count }, () => made(g, item, depth));
  const start = declare(g, `Vec<${item}>`, "Vec::new()", {
    mutable: g.chance(count > 0 ? 0.95 : 0.5),
    annotate: count === 0 ? 0.97 : 0.15,
  });
  const { name } = g.variables.at(-1);
  return [start, ...pushed.map((value) => `${name}.push(${value});`)].join("\n");
}

function newOption(g, depth) {
  const list = oneList(g);
  const ways = [
    () => declare(g, "Option<u32>", `Some(${g.value("u32", depth + 2)})`),
    () => declare(g, "Option<u32>", "None", { annotate: 0.97 }),
    () =>
      declare(g, "Option<String>", g.pick([`Some(String::from(${text(g)}))`, "None"]), {
        annotate: 0.6,
      }),
    () => declare(g, "Option<Part>", `find_part(${text(g)})`),
    () => declare(g, "Option<Map>", g.pick(["Some(take_map())", "None"]), { annotate: 0.6 }),
  ];
  if (list) {
    const { name, item } = list;
    ways.push(
      () => declare(g, `Option<${item}>`, `${name}.pop()`, { annotate: 0 }),
      () => declare(g, `Option<&${item}>`, `${name}.${g.pick(["first()", "get(0)", "get(1)"])}`),
    );
  }
  return g.pick(ways)();
}

function newText(g) {
  return declare(g, "String", g.pick([`String::from(${text(g)})`, `read_log(${text(g)})`]));
}

// What can be done with a value of the type, by the name of a place that holds it.
function readUse(g, type, name) {
  const item = itemOf(type);
  if (type === "u32")
    return g.pick([`walk(${name});`, `show_fuel(${name});`, `let n = ${name} + 1;`]);
  if (type === "bool") return g.pick([`set_doors(${name});`, `if ${name} { walk(1); }`]);
  if (type === "String")
    return g.pick([`broadcast(&${name});`, `board(&${name});`, `count_crew(${name}.len());`]);
  if (type === "Map") return `read(&${name});`;
  if (type === "Tank") return g.pick([`walk(${name}.level);`, `set_doors(${name}.sealed);`]);
  if (type === "Ship")
    return g.pick([
      `walk(${name}.fuel);`,
      `broadcast(&${name}.name);`,
      `walk(${name}.tank.level);`,
    ]);
  if (item) return g.pick([`count_crew(${name}.len());`, `set_doors(${name}.is_empty());`]);
  return `count_crew(${name});`;
}

const ALL = [
  "u32",
  "bool",
  "String",
  "Map",
  "Tank",
  "Ship",
  "Vec<u32>",
  "Vec<String>",
  "Vec<Tank>",
];

function anyPlace(g, types = ALL) {
  const found = types.flatMap((type) => places(g, type).map((p) => ({ ...p, type })));
  return found.length === 0 ? undefined : g.pick(found);
}

function read(g, depth) {
  const found = anyPlace(g);
  return found ? readUse(g, found.type, found.name) : newTank(g, depth);
}

function change(g, depth) {
  const kind = g.pick([
    "u32",
    "u32",
    "bool",
    "String",
    "Map",
    "Tank",
    "Ship",
    "Vec<u32>",
    "Option<u32>",
  ]);
  const found = changed(g, kind);
  if (!found) return g.pick([newTank, newShip, newShip])(g, depth);
  const { name } = found;
  if (kind === "u32") {
    return g.pick([
      `${name} = ${g.value("u32", depth + 1)};`,
      `${name} += ${small(g)};`,
      `${name} %= 7;`,
    ]);
  }
  if (kind === "bool") return `${name} = ${g.value("bool", depth + 1)};`;
  if (kind === "String") {
    return g.pick([`${name}.push_str(${text(g)});`, `${name} = String::from(${text(g)});`]);
  }
  if (kind === "Map") return g.pick([`draw_route(&mut ${name});`, `${name} = take_map();`]);
  if (kind === "Tank") {
    const ways = [`${name} = ${tankValue(g, depth)};`, `${name}.level += 1;`];
    if (has(g, "Tank.fill"))
      ways.push(`${name}.fill(${g.value("u32", depth + 1)});`, `${name}.fill(${name}.level);`);
    if (has(g, "top_up")) ways.push(`top_up(&mut ${name}, ${small(g)});`);
    return g.pick(ways);
  }
  if (kind === "Ship") {
    const ways = [
      `${name}.fuel += 1;`,
      `${name}.tank.level = ${name}.fuel;`,
      `${name}.log.push(${name}.fuel);`,
    ];
    if (has(g, "Ship.record"))
      ways.push(`${name}.record(${g.value("u32", depth + 1)});`, `${name}.record(${name}.fuel);`);
    if (has(g, "Ship.burn"))
      ways.push(`walk(${name}.burn(${small(g)}));`, `${name}.burn(${name}.tank.level);`);
    if (has(g, "Ship.tank_mut")) ways.push(`${name}.tank_mut().level += 2;`);
    return g.pick(ways);
  }
  if (kind === "Vec<u32>") {
    return g.pick([
      `${name}.push(${g.value("u32", depth + 1)});`,
      `${name}.pop();`,
      `${name}[0] += 1;`,
      `${name} = Vec::new();`,
    ]);
  }
  return g.pick([`${name} = Some(${g.value("u32", depth + 1)});`, `${name} = None;`]);
}

// A reference to a place, or one that a method or a function gives back.
function lend(g, depth) {
  const ways = [];
  const all = ALL.flatMap((type) => places(g, type).map((p) => ({ ...p, type })));
  const fitting = rarely(g, all, (p) => p.ref);
  const found = fitting.length === 0 ? undefined : g.pick(fitting);
  if (found) {
    const mutable = found.can ? g.chance(0.5) : g.chance(0.08);
    const type = `&${mutable ? "mut " : ""}${found.type}`;
    const way = () =>
      declare(g, type, `&${mutable ? "mut " : ""}${found.name}`, { mutable: g.chance(0.1) });
    ways.push(way, way, way);
  }
  const lent = (type, value) =>
    ways.push(() => declare(g, type, value, { mutable: g.chance(0.1) }));
  const tank = place(g, "Tank");
  const other = place(g, "Tank");
  const ship = place(g, "Ship");
  const word = place(g, "String");
  const second = place(g, "String");
  const numbers = place(g, "Vec<u32>");
  const number = place(g, "u32");
  const list = oneList(g);
  if (tank && has(g, "Tank.gauge")) lent("&u32", `${tank.name}.gauge()`);
  if (tank && has(g, "Tank.gauge_mut")) lent("&mut u32", `${tank.name}.gauge_mut()`);
  if (ship && has(g, "Ship.name")) lent("&String", `${ship.name}.name()`);
  if (ship && has(g, "Ship.entries")) lent("&Vec<u32>", `${ship.name}.entries()`);
  if (ship && has(g, "Ship.chart")) lent("&Map", `${ship.name}.chart()`);
  if (ship && has(g, "Ship.tank_mut")) lent("&mut Tank", `${ship.name}.tank_mut()`);
  if (ship && has(g, "Ship.last")) lent("Option<&u32>", `${ship.name}.last()`);
  if (word && second && has(g, "longer")) lent("&String", `longer(&${word.name}, &${second.name})`);
  if (numbers && has(g, "head")) lent("Option<&u32>", `head(&${numbers.name})`);
  if (tank && other && has(g, "fuller")) lent("&Tank", `fuller(&${tank.name}, &${other.name})`);
  if (tank && has(g, "dial")) lent("&u32", `dial(&${tank.name})`);
  if (number && has(g, "older")) lent("&u32", `older(&${number.name}, &${small(g)})`);
  if (ship && has(g, "engine")) lent("&Tank", `engine(&${ship.name})`);
  if (list) lent(`Option<&${list.item}>`, `${list.name}.${g.pick(["first()", "get(0)"])}`);
  return ways.length === 0 ? newShip(g, depth) : g.pick(ways)();
}

// Something done through a reference that a variable holds.
function follow(g, depth) {
  const variable = g.find(({ type }) => isRef(type));
  if (!variable) return lend(g, depth);
  const { name, type } = variable;
  const to = bare(type);
  const mutable = type.startsWith("&mut ") || g.chance(0.05);
  if (to === "u32") {
    const ways = [`walk(*${name});`, `walk(*${name} + 1);`, `show_fuel(*${name});`];
    if (mutable) ways.push(`*${name} += 1;`, `*${name} = ${small(g)};`);
    return g.pick(ways);
  }
  const ways = [readUse(g, to, name)];
  if (to === "String") ways.push(`broadcast(${name});`, `board(${name});`);
  if (to === "Map") ways.push(`read(${name});`);
  if (to === "Tank" && has(g, "Tank.level")) ways.push(`walk(${name}.level());`);
  if (to === "Tank" && mutable) ways.push(`${name}.level += 1;`);
  if (to === "Tank" && mutable && has(g, "Tank.fill")) ways.push(`${name}.fill(${small(g)});`);
  if (to === "Ship" && mutable) ways.push(`${name}.fuel += 1;`);
  if (to.startsWith("Vec<"))
    ways.push(`for item in ${name} ${braces([readUse(g, itemOf(to), "item")])}`);
  if (to === "Vec<u32>") ways.push(`tie(${name});`, `walk(${name}[0]);`);
  if (to === "Vec<u32>" && mutable) ways.push(`${name}.push(1);`, `${name}[0] = 2;`);
  if (to === "Vec<u32>" && has(g, "sum")) ways.push(`walk(sum(${name}));`);
  return g.pick(ways);
}

// A block with a variable of its own for what was found.
function withItem(g, name, type, write) {
  return g.scoped(() => {
    g.declare(name, type);
    return write();
  });
}

function inside(g, depth, name, type) {
  return withItem(g, name, type, () => {
    const lines = [];
    if (g.chance(0.8)) {
      const to = bare(type);
      lines.push(type === "&u32" || type === "&mut u32" ? `walk(*${name});` : readUse(g, to, name));
    }
    if (g.chance(0.4)) lines.push(...g.statements(depth + 1, 1));
    return braces(lines);
  });
}

function loop(g, depth) {
  const list = oneList(g);
  if (!list) return newList(g, depth);
  const { name, item, ref, part } = list;
  let how = g.pick(part ? ["&", "&", "&mut "] : ["&", "&", "&mut ", "", ""]);
  if (ref && g.chance(0.95)) how = "";
  const type = how + item;
  const head = `for item in ${how}${name}`;
  return `${head} ${g.inLoop(() => inside(g, depth, "item", type))}`;
}

function drain(g, depth) {
  const list = oneList(g);
  if (!list) return newList(g, depth);
  const body = g.inLoop(() => inside(g, depth, "item", list.item));
  return `while let Some(item) = ${list.name}.pop() ${body}`;
}

const OPTIONS = [
  "Option<u32>",
  "Option<String>",
  "Option<Map>",
  "Option<Part>",
  "Option<Tank>",
  "Option<&u32>",
  "Option<&String>",
  "Option<&Tank>",
  "Option<&Map>",
];

function anOption(g) {
  const found = OPTIONS.flatMap((type) => places(g, type, false).map((p) => ({ ...p, type })));
  const list = oneList(g);
  if (list && (found.length === 0 || g.chance(0.3))) {
    const [call, item] = g.pick([
      ["pop()", list.item],
      ["first()", `&${list.item}`],
      ["get(1)", `&${list.item}`],
    ]);
    return { name: `${list.name}.${call}`, type: `Option<${item}>`, fresh: true };
  }
  return found.length === 0 ? undefined : g.pick(found);
}

function open(g, depth) {
  const found = anOption(g);
  if (!found) return newOption(g, depth);
  const item = itemOf(found.type);
  const how = found.fresh || isRef(item) ? "" : g.pick(["", "", "&", "&mut "]);
  const value = how + found.name;
  const some = () => inside(g, depth, "got", how + item);
  const none = () => braces(g.scoped(() => g.statements(depth + 1, 1)));
  if (g.features.some((feature) => feature.matches) && g.chance(0.5)) {
    const arms = [`Some(got) => ${some()}`, g.pick([`None => ${none()}`, "None => {}", "_ => {}"])];
    if (g.chance(0.2)) arms.reverse();
    if (g.chance(0.05)) arms.pop();
    return `match ${value} {\n  ${arms.join(",\n  ")},\n}`;
  }
  const rest = g.chance(0.4) ? ` else ${none()}` : "";
  return `if let Some(got) = ${value} ${some()}${rest}`;
}

function askOption(g, depth) {
  const found = anOption(g);
  if (!found) return newOption(g, depth);
  const { name, type } = found;
  const item = itemOf(type);
  if (item === "Part")
    return g.pick([`fit(${name}.unwrap());`, `if ${name}.is_none() { use_spare(); }`]);
  return g.pick([
    `set_doors(${name}.is_some());`,
    `if ${name}.is_none() { walk(1); }`,
    readUse(g, bare(item), `${name}.unwrap()`),
    `set_doors(${name} == None);`,
    item.endsWith("u32")
      ? `set_doors(${name} != Some(${item === "u32" ? "" : "&"}${small(g)}));`
      : `set_doors(${name} == ${name});`,
  ]);
}

// A value given away: to a variable, a function, a method, a list or a field.
function give(g, depth) {
  const ways = [];
  const kinds = ["String", "Map", "Tank", "Ship", "Vec<u32>", "Vec<Tank>"];
  const all = kinds.flatMap((type) => places(g, type, false).map((p) => ({ ...p, type })));
  const fitting = rarely(g, all, (p) => p.part);
  const found = fitting.length === 0 ? undefined : g.pick(fitting);
  if (found) {
    const { name, type } = found;
    ways.push(
      () => declare(g, type, name, { annotate: 0 }),
      () => declare(g, type, name, { annotate: 0 }),
      () => `drop(${name});`,
    );
    if (type === "Map") ways.push(() => `pack(${name});`);
    if (type === "Map" || type === "String" || type === "Vec<u32>") {
      ways.push(() => declare(g, type, `${name}.clone()`, { annotate: 0 }));
    }
  }
  const tank = holder(g, "Tank");
  const ship = holder(g, "Ship");
  const maps = place(g, "Vec<Map>");
  const tanks = place(g, "Vec<Tank>");
  if (tank && tanks) ways.push(() => `${tanks.name}.push(${tank.name});`);
  if (tank && ship) ways.push(() => `${ship.name}.tank = ${tank.name};`);
  if (tank && has(g, "Tank.drain")) ways.push(() => `walk(${tank.name}.drain());`);
  if (ship && has(g, "Ship.launch")) ways.push(() => `${ship.name}.launch();`);
  if (ship && has(g, "Ship.scrap")) ways.push(() => declare(g, "Map", `${ship.name}.scrap()`));
  if (ship && has(g, "scrapped")) ways.push(() => `walk(scrapped(${ship.name}));`);
  if (maps && has(g, "stock")) ways.push(() => `stock(&mut ${maps.name}, take_map());`);
  if (ship && g.chance(0.1)) {
    ways.push(() => declare(g, "Tank", `${ship.name}.tank`, { annotate: 0 }));
  }
  return ways.length === 0 ? newShip(g, depth) : g.pick(ways)();
}

// Two of a kind compared, and a list or a struct given to a function that reads it.
function judge(g, depth) {
  const ways = [];
  const list = oneList(g);
  if (list && list.item !== "Map" && list.item !== "Tank") {
    const other = place(g, `Vec<${list.item}>`);
    ways.push(() => `set_doors(${list.name} ${g.pick(["==", "!="])} ${other.name});`);
    ways.push(() => `set_doors(${list.name}.len() > ${small(g)});`);
  }
  if (list?.item === "u32") {
    ways.push(() => `set_doors(${list.name}.first() == Some(&${small(g)}));`);
    if (has(g, "sum")) ways.push(() => `walk(sum(&${list.name}));`);
  }
  if (list?.item === "String" && has(g, "roll")) ways.push(() => `roll(&${list.name});`);
  const tank = place(g, "Tank");
  if (tank && has(g, "Tank.fuller"))
    ways.push(() => `set_doors(${tank.name}.fuller(&${place(g, "Tank").name}));`);
  const slot = place(g, "Option<u32>", false);
  if (slot && has(g, "choose")) ways.push(() => `walk(choose(${slot.name}));`);
  return ways.length === 0 ? newList(g, depth) : g.pick(ways)();
}

// Some of this in curly brackets of its own, so that a loan or a value can end early.
function group(g, depth) {
  if (depth > 1) return follow(g, depth);
  const body = () =>
    braces(
      g.scoped(() => [
        statement(g, depth + 1),
        statement(g, depth + 1),
        ...g.statements(depth + 1, 1),
      ]),
    );
  return g.pick([
    body,
    () => `if ${condition(g, depth)} ${body()}`,
    () => `for k${++g.made} in 0..2 ${g.inLoop(body)}`,
  ])();
}

const WAYS = [
  newTank,
  newShip,
  newShip,
  newList,
  newList,
  newOption,
  newText,
  read,
  read,
  change,
  change,
  change,
  lend,
  lend,
  lend,
  follow,
  follow,
  follow,
  give,
  give,
  loop,
  drain,
  open,
  open,
  askOption,
  judge,
  group,
];

// Mostly something is there to work on: a program often starts by making one or two.
function statement(g, depth) {
  const made = seen(g).some(({ type }) => /^(Tank|Ship|Vec|Option)/.test(type));
  if (made || g.chance(0.3)) return g.pick(WAYS)(g, depth);
  const first = g.pick([newTank, newShip, newShip, newList, newList])(g, depth);
  return `${first}\n${g.pick(WAYS)(g, depth)}`;
}

// fn items for the struct or functions, mostly ones that no change can break.
function items(g) {
  // Among other features, only some programs have any of this, so that the rest are as
  // full of the older features as before.
  const alone = g.features.every((feature) => feature === structs || feature.matches);
  if (!alone && !g.chance(0.4)) return [];
  g.structs = new Set();
  const found = [];
  const add = (source) => (g.chance(0.15) ? found : g.fixed).push(source);
  const methods = (type, fns, always) => {
    const bodies = [always];
    for (const [name, source] of Object.entries(fns)) {
      if (!g.chance(0.5)) continue;
      g.structs.add(`${type}.${name}`);
      bodies.push(source);
    }
    return `impl ${type} ${braces(bodies)}`;
  };
  add(TANK);
  add(methods("Tank", TANK_FNS, "fn new(level: u32) -> Self { Self { level, sealed: false } }"));
  add(SHIP);
  add(
    methods(
      "Ship",
      SHIP_FNS,
      'fn new(fuel: u32) -> Ship { let tank = Tank::new(fuel % 7); Ship { fuel, name: String::from("Ferro"), tank, log: Vec::new(), chart: take_map(), spare: None } }',
    ),
  );
  for (const [name, source] of Object.entries(HELPERS)) {
    if (!g.chance(0.35)) continue;
    g.structs.add(name);
    add(source);
  }
  return found;
}

function literal(g, type) {
  if (type === "u32") return small(g);
  if (type === "bool") return g.pick(["true", "false"]);
  if (type === "Tank") return tankValue(g, 3);
  if (type === "Ship") return shipValue(g, 3);
  if (type === "Map") return "take_map()";
  if (type === "String") return `String::from(${text(g)})`;
  if (type === "Option<u32>") return "None";
  return "Vec::new()";
}

// Ways to get a number or true or false out of what is in sight.
function values(g, type, depth) {
  if (!g.structs || depth > 2 || (type !== "u32" && type !== "bool")) return [];
  const ways = [];
  const field = place(g, type);
  if (field) ways.push(() => field.name);
  const tank = place(g, "Tank");
  const slot = place(g, "Option<u32>", false);
  const numbers = place(g, "Vec<u32>");
  if (type === "u32") {
    const lent = g.find((v) => bare(v.type) === "u32" && isRef(v.type));
    if (lent) ways.push(() => `*${lent.name}`);
    if (tank && has(g, "Tank.level")) ways.push(() => `${tank.name}.level()`);
    if (slot) ways.push(() => `${slot.name}.unwrap()`);
    if (numbers) {
      ways.push(
        () => `${numbers.name}.len() as u32`,
        () => `${numbers.name}[${g.int(2)}]`,
      );
      if (has(g, "sum")) ways.push(() => `sum(&${numbers.name})`);
    }
  } else {
    if (slot) {
      ways.push(
        () => `${slot.name}.is_some()`,
        () => `${slot.name} == Some(${small(g)})`,
        () => `${slot.name} ${g.pick(["==", "!=", "<", ">="])} None`,
      );
    }
    if (numbers) ways.push(() => `${numbers.name}.is_empty()`);
  }
  return ways.length === 0 ? [] : [() => g.pick(ways)()];
}

export const structs = {
  literals: ["u32", "bool", "Tank", "Ship", "Vec<u32>", "Option<u32>", "Map", "String"],
  literal,
  items,
  values,
  statements(g, depth) {
    if (!g.structs) return [];
    // One way among the others, so that the older features are still written as often.
    const one = () => statement(g, depth);
    return [one, one, one];
  },
  // Each is only for a program that has something of this in it.
  changes: [
    // A lifetime lost, or changed for another.
    (g, list) => {
      const marks = list.flatMap((token, at) => (token === "'" ? [at] : []));
      if (marks.length === 0) return null;
      const at = g.pick(marks);
      if (g.chance(0.3)) return list.with(at + 1, g.pick(["a", "b", "_", "static"]));
      return list.toSpliced(at, list[at + 2] === " " ? 3 : 2);
    },
    // The names of the lifetimes of a fn lost.
    (g, list) => {
      const opens = list.flatMap((token, at) =>
        token === "<" && list[at + 1] === "'" ? [at] : [],
      );
      if (opens.length === 0) return null;
      const at = g.pick(opens);
      const close = list.indexOf(">", at);
      return close < 0 ? null : list.toSpliced(at, close - at + 1);
    },
    // A & lost, or one too many, or one that now asks to change.
    replace(
      (token) => token === "&",
      () => "",
    ),
    replace(
      (token, at, all) =>
        /^[a-z]/.test(token) && /^[(=]$/.test(all[at - 1] === " " ? all[at - 2] : all[at - 1]),
      (g, token) => `${g.pick(["&", "&", "&mut ", "*"])}${token}`,
    ),
    replace(
      (token, at, all) => token === "&" && all[at + 1] !== "mut",
      () => "&mut ",
    ),
    // One field for another.
    replace(
      (token, at, all) =>
        all[at - 1] === "." && /^(level|sealed|fuel|name|tank|log|chart|spare)$/.test(token),
      (g) => g.pick(["level", "sealed", "fuel", "name", "tank", "log", "chart", "spare", "size"]),
    ),
    // A value used again after the line that may have given it away.
    lines((g, all, at) => all.splice(at + 1, 0, all[at])),
  ].map((change) => (g, list) => (g.structs ? change(g, list) : null)),
};
