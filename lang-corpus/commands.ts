// The commands that the programs in lang-corpus/ may use. The corpus test, verify:rust
// and the fuzzer all use this one list.
import type { CommandSignature, RustType } from "../src/lang/types";

const unit: RustType = { kind: "unit" };
const u32: RustType = { kind: "u32" };
const u8: RustType = { kind: "u8" };
const i32: RustType = { kind: "i32" };
const pair: RustType = { kind: "tuple", items: [i32, i32] };
const str: RustType = { kind: "ref", mutable: false, to: { kind: "str" } };
const crate: RustType = { kind: "named", name: "Crate" };
const borrowed = (mutable: boolean): RustType => ({ kind: "ref", mutable, to: crate });

export const commands: CommandSignature[] = [
  { name: "walk", params: [{ name: "tiles", type: u32 }], result: unit },
  { name: "turn_left", params: [], result: unit },
  { name: "turn_right", params: [], result: unit },
  { name: "pick_up", params: [], result: crate },
  { name: "scan", params: [{ name: "item", type: borrowed(false) }], result: unit },
  { name: "repair", params: [{ name: "item", type: borrowed(true) }], result: unit },
  { name: "give", params: [{ name: "item", type: crate, givenTo: "the drone" }], result: unit },
  { name: "set_range", params: [{ name: "tiles", type: u8 }], result: unit },
  { name: "set_offset", params: [{ name: "tiles", type: i32 }], result: unit },
  { name: "send", params: [{ name: "message", type: str }], result: unit },
  { name: "receive", params: [], result: { kind: "String" } },
  { name: "locate", params: [], result: pair },
  { name: "send_position", params: [{ name: "position", type: pair }], result: unit },
  { name: "tune", params: [{ name: "frequency", type: u32 }], result: unit },
];
