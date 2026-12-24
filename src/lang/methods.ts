// The built-in methods, with their signatures.
// receiver says how the method takes the value before the dot.
export type Method = {
  name: string;
  receiver: "ref" | "mutRef" | "value";
  // text is a String or &str, and list a Vec, an array or a slice. T is what a Vec, a list
  // or an Option holds.
  on: ("text" | "list" | "vec" | "option" | "result" | "any")[];
  params: ("&str" | "usize" | "T")[];
  result:
    | "usize" | "&str" | "String" | "unit" | "bool" | "Result" | "T" | "Option<T>"
    | "Option<&T>" | "same"; // prettier-ignore
  rust: string; // as Rust's documentation writes it
};

export const METHODS: Method[] = [
  {
    name: "len",
    receiver: "ref",
    on: ["text", "list"],
    params: [],
    result: "usize",
    rust: "fn len(&self) -> usize",
  },
  {
    name: "trim",
    receiver: "ref",
    on: ["text"],
    params: [],
    result: "&str",
    rust: "fn trim(&self) -> &str",
  },
  {
    name: "to_string",
    receiver: "ref",
    on: ["text"],
    params: [],
    result: "String",
    rust: "fn to_string(&self) -> String",
  },
  {
    name: "clone",
    receiver: "ref",
    on: ["any"],
    params: [],
    result: "same",
    rust: "fn clone(&self) -> Self",
  },
  {
    name: "push_str",
    receiver: "mutRef",
    on: ["text"],
    params: ["&str"],
    result: "unit",
    rust: "fn push_str(&mut self, string: &str)",
  },
  {
    name: "parse",
    receiver: "ref",
    on: ["text"],
    params: [],
    result: "Result",
    rust: "fn parse<F>(&self) -> Result<F, F::Err>",
  },
  {
    name: "unwrap",
    receiver: "value",
    on: ["result", "option"],
    params: [],
    result: "T",
    rust: "fn unwrap(self) -> T",
  },
  {
    name: "is_empty",
    receiver: "ref",
    on: ["text", "list"],
    params: [],
    result: "bool",
    rust: "fn is_empty(&self) -> bool",
  },
  {
    name: "push",
    receiver: "mutRef",
    on: ["vec"],
    params: ["T"],
    result: "unit",
    rust: "fn push(&mut self, value: T)",
  },
  {
    name: "pop",
    receiver: "mutRef",
    on: ["vec"],
    params: [],
    result: "Option<T>",
    rust: "fn pop(&mut self) -> Option<T>",
  },
  {
    name: "get",
    receiver: "ref",
    on: ["list"],
    params: ["usize"],
    result: "Option<&T>",
    rust: "fn get(&self, index: usize) -> Option<&T>",
  },
  {
    name: "first",
    receiver: "ref",
    on: ["list"],
    params: [],
    result: "Option<&T>",
    rust: "fn first(&self) -> Option<&T>",
  },
  {
    name: "is_some",
    receiver: "ref",
    on: ["option"],
    params: [],
    result: "bool",
    rust: "fn is_some(&self) -> bool",
  },
  {
    name: "is_none",
    receiver: "ref",
    on: ["option"],
    params: [],
    result: "bool",
    rust: "fn is_none(&self) -> bool",
  },
];

export const method = (name: string) => METHODS.find((found) => found.name === name);
