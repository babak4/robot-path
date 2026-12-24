// The commands that the programs in lang-corpus/ may use. The corpus test, verify:rust
// and the fuzzer all use this one list.
import { command } from "../src/lang/commands";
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
  command("fn take_map() -> Map"),
  command("fn read(map: &Map)"),
  command("fn draw_route(map: &mut Map)"),
  command("fn pack(map: Map)", "the pack"),
  command("fn take_rope() -> [u32; 6]"),
  command("fn tie(part: &[u32])"),
  command("fn mark(part: &mut [u32])"),
  command("fn set_fuel(level: u32)"),
  command("fn set_doors(closed: bool)"),
  command("fn show_fuel(level: u32)"),
  command("fn start_engines(fuel: u32)"),
  command("fn crew_list() -> Vec<String>"),
  command("fn board(name: &str)"),
  command("fn count_crew(aboard: usize)"),
  command("fn find_part(name: &str) -> Option<Part>"),
  command("fn fit(part: Part)", "the engine"),
  command("fn use_spare()"),
  command("fn read_log(name: &str) -> String"),
  command("fn broadcast(message: &str)"),
  command("fn read_fuel() -> u32"),
  command("fn add_fuel(litres: u32)"),
  command("fn close_hatch()"),
  command("fn launch()"),
];

// The command types that have .clone().
export const cloneable = ["Map"];
