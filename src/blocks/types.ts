// Blocks are a way to enter source text. Everything after the editor sees only the text.
export type BlockPart =
  | { kind: "text"; text: string }
  // Typed by the player. A slot that a call can go without, such as the brackets of
  // walk(), is optional: Run works with it empty, so the player sees rustc's error.
  | { kind: "slot"; id: string; label: string; width: number; optional?: true }
  | { kind: "toggle"; id: string; text: string; label: string } // such as ";" or "mut "
  | { kind: "body"; id: string }; // holds blocks, indented by 2

export type BlockTemplate = { id: string; parts: BlockPart[] };

export type BlockNode = {
  key: number; // unique in one program
  template: string;
  slots: Record<string, string>;
  toggles: Record<string, boolean>;
  bodies: Record<string, BlockNode[]>;
};
