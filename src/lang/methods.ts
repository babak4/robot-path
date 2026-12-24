// The built-in methods, with their signatures.
// receiver says how the method takes the value before the dot.
export type Method = {
  name: string;
  receiver: "ref" | "mutRef" | "value";
  on: "text" | "result" | "any"; // text is a String or &str
  params: "&str"[];
  result: "usize" | "&str" | "String" | "unit" | "Result" | "ok" | "same";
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
    on: "any",
    params: [],
    result: "same",
    rust: "fn clone(&self) -> Self",
  },
  {
    name: "push_str",
    receiver: "mutRef",
    on: "text",
    params: ["&str"],
    result: "unit",
    rust: "fn push_str(&mut self, string: &str)",
  },
  {
    name: "parse",
    receiver: "ref",
    on: "text",
    params: [],
    result: "Result",
    rust: "fn parse<F>(&self) -> Result<F, F::Err>",
  },
  {
    name: "unwrap",
    receiver: "value",
    on: "result",
    params: [],
    result: "ok",
    rust: "fn unwrap(self) -> T",
  },
];

export const method = (name: string) => METHODS.find((found) => found.name === name);

// Methods that Rust gives to every type, or that it looks for on every type, and then has
// words of its own for. So one of these is never "no method named".
const ON_EVERY_TYPE = new Set(
  (
    "into try_into to_owned to_string clone clone_from clone_into eq ne cmp partial_cmp lt le gt ge " +
    "max min clamp into_iter into_future poll as_ref as_mut by_ref next size_hint count last nth " +
    "step_by chain zip map for_each filter filter_map enumerate peekable skip_while take_while " +
    "map_while skip take scan flat_map flatten fuse inspect collect partition is_partitioned " +
    "try_fold try_for_each fold reduce try_reduce all any find find_map try_find position " +
    "rposition max_by_key max_by min_by_key min_by rev unzip copied cloned cycle array_chunks sum " +
    "product cmp_by partial_cmp_by eq_by is_sorted is_sorted_by is_sorted_by_key next_back " +
    "advance_by advance_back_by nth_back try_rfold rfold rfind len is_empty extend extend_one " +
    "hash hash_slice fmt borrow borrow_mut type_id default from try_from iter call call_mut " +
    "call_once intersperse intersperse_with map_windows collect_into partition_in_place next_chunk " +
    "async_call add sub mul div rem neg not index index_mut deref deref_mut"
  ).split(" "),
);
export const onEveryType = (name: string) => ON_EVERY_TYPE.has(name);
