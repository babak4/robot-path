// The blocks of level 1, on top of the three moves. Each line that needs a ; has one the
// player can switch off and on, as in step 1.1.
import type { BlockTemplate } from "../blocks";

const semicolon = { kind: "toggle", id: "semi", text: ";", label: "semicolon" } as const;

const name = { kind: "slot", id: "name", label: "name", width: 8 } as const;
const value = { kind: "slot", id: "value", label: "value", width: 5 } as const;

// let distance = 4; or, with mut, let mut battery = 10;
export const letBlock = (withMut: boolean): BlockTemplate => ({
  id: "let",
  parts: [
    { kind: "text", text: "let " },
    ...(withMut ? [{ kind: "toggle", id: "mut", text: "mut ", label: "mut" } as const] : []),
    name,
    { kind: "text", text: " = " },
    value,
    semicolon,
  ],
});

// let range: u8 = 5;
export const typedLet: BlockTemplate = {
  id: "typed_let",
  parts: [
    { kind: "text", text: "let " },
    name,
    { kind: "text", text: ": " },
    { kind: "slot", id: "type", label: "type", width: 4 },
    { kind: "text", text: " = " },
    value,
    semicolon,
  ],
};

// battery -= 3;
export const takeAway: BlockTemplate = {
  id: "take_away",
  parts: [name, { kind: "text", text: " -= " }, value, semicolon],
};

// A command that takes one value, such as show_battery(battery);. The slot can be left
// empty, so that the player sees rustc's error.
export const callBlock = (command: string, param: string): BlockTemplate => ({
  id: command,
  parts: [
    { kind: "text", text: `${command}(` },
    { kind: "slot", id: param, label: param, width: 7, optional: true },
    { kind: "text", text: ")" },
    semicolon,
  ],
});

const condition = { kind: "slot", id: "condition", label: "condition", width: 10 } as const;

export const ifBlock: BlockTemplate = {
  id: "if",
  parts: [
    { kind: "text", text: "if " },
    condition,
    { kind: "text", text: " {" },
    { kind: "body", id: "then" },
    { kind: "text", text: "}" },
  ],
};

export const ifElseBlock: BlockTemplate = {
  id: "if_else",
  parts: [
    { kind: "text", text: "if " },
    condition,
    { kind: "text", text: " {" },
    { kind: "body", id: "then" },
    { kind: "text", text: "} else {" },
    { kind: "body", id: "else" },
    { kind: "text", text: "}" },
  ],
};
