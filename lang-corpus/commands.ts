// The commands that the programs in lang-corpus/ may use. The corpus test, verify:rust
// and the fuzzer all use this one list.
import type { CommandSignature, RustType } from "../src/lang/types";

const unit: RustType = { kind: "unit" };
const u32: RustType = { kind: "u32" };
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
];
