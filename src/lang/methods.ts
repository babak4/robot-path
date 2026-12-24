// The built-in methods of the language of levels 1 to 3, with their signatures.
// receiver says how the method takes the value before the dot.
export type Method = {
  name: string;
  receiver: "ref" | "mutRef";
  on: "text"; // String or &str
  params: "&str"[];
  result: "usize" | "&str" | "String" | "unit";
  rust: string; // as Rust's documentation writes it
};

export const METHODS: Method[] = [
  {
    name: "len",
    receiver: "ref",
    on: "text",
    params: [],
    result: "usize",
    rust: "fn len(&self) -> usize",
  },
  {
    name: "trim",
    receiver: "ref",
    on: "text",
    params: [],
    result: "&str",
    rust: "fn trim(&self) -> &str",
  },
  {
    name: "to_string",
    receiver: "ref",
    on: "text",
    params: [],
    result: "String",
    rust: "fn to_string(&self) -> String",
  },
  {
    name: "clone",
    receiver: "ref",
    on: "text",
    params: [],
    result: "String",
    rust: "fn clone(&self) -> String",
  },
  {
    name: "push_str",
    receiver: "mutRef",
    on: "text",
    params: ["&str"],
    result: "unit",
    rust: "fn push_str(&mut self, string: &str)",
  },
];

export const method = (name: string) => METHODS.find((found) => found.name === name);
