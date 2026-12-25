// Keeps progress in the browser, and turns it into a save code and back. Browser storage
// can be cleared or turned off, so every failure falls back safely.
import { emptyProgress, SAVE_VERSION, type Progress } from "./progress";
import { freshStep, type Settlement, type StepRecord } from "./scoring";

export const STORAGE_KEY = "robot-path-progress";
export const UNREADABLE_KEY = "robot-path-progress-unreadable";
const CODE_PREFIX = "RP";

export type Restored = { ok: true; progress: Progress } | { ok: false; message: string };

const DAMAGED = "This save code is damaged. Copy it again, in full, and paste it here.";

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const isCount = (value: unknown) => Number.isInteger(value) && (value as number) >= 0;

function isStep(value: unknown): value is StepRecord {
  return (
    isRecord(value) &&
    typeof value.solved === "boolean" &&
    typeof value.hintUsed === "boolean" &&
    typeof value.wonBack === "boolean"
  );
}

function isSettlement(value: unknown): value is Settlement {
  return (
    isRecord(value) &&
    typeof value.passed === "boolean" &&
    typeof value.perfect === "boolean" &&
    isCount(value.earned) &&
    isCount(value.spent) &&
    isCount(value.bonusAfter)
  );
}

// Checks every field, so that nothing damaged reaches the game.
export function fromData(data: unknown): Restored {
  if (!isRecord(data)) return { ok: false, message: DAMAGED };
  if (typeof data.version === "number" && data.version > SAVE_VERSION) {
    return {
      ok: false,
      message: "This save code comes from a newer version of the game, so it cannot be used here.",
    };
  }
  const { steps, levels, bonus } = data;
  const valid =
    data.version === SAVE_VERSION &&
    isCount(bonus) &&
    isRecord(steps) &&
    Object.entries(steps).every(([id, step]) => /^(0|\d\.\d)$/.test(id) && isStep(step)) &&
    isRecord(levels) &&
    Object.entries(levels).every(([level, done]) => /^\d$/.test(level) && isSettlement(done));
  if (!valid) return { ok: false, message: DAMAGED };
  return { ok: true, progress: withStep0(data as Progress) };
}

// A save from before level 0 was in the game has no step 0. A player who has solved 1.1 is
// past it, so it counts as solved, or every later step would be closed.
function withStep0(progress: Progress): Progress {
  if (progress.steps["0"]?.solved || !progress.steps["1.1"]?.solved) return progress;
  return { ...progress, steps: { "0": { ...freshStep, solved: true }, ...progress.steps } };
}

// FNV-1a, so that a code with a changed or missing letter is caught.
function checksum(text: string): string {
  let hash = 0x811c9dc5;
  for (let index = 0; index < text.length; index++) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(36).padStart(7, "0");
}

const toBase64Url = (text: string) =>
  btoa(text).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const fromBase64Url = (code: string) => atob(code.replace(/-/g, "+").replace(/_/g, "/"));

export function toSaveCode(progress: Progress): string {
  const body = toBase64Url(JSON.stringify(progress));
  return `${CODE_PREFIX}${SAVE_VERSION}-${body}-${checksum(body)}`;
}

export function fromSaveCode(code: string): Restored {
  const trimmed = code.replace(/\s+/g, "");
  if (trimmed === "") return { ok: false, message: "Paste a save code first." };
  const found = /^RP(\d+)-([A-Za-z0-9_-]+)-([0-9a-z]+)$/.exec(trimmed);
  if (!found) return { ok: false, message: DAMAGED };
  const [, , body = "", sum] = found;
  if (checksum(body) !== sum) return { ok: false, message: DAMAGED };
  try {
    return fromData(JSON.parse(fromBase64Url(body)));
  } catch {
    return { ok: false, message: DAMAGED };
  }
}

type Store = Pick<Storage, "getItem" | "setItem">;

// The browser's storage, or null where it is turned off or blocked.
export function browserStore(): Store | null {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

// The progress in stored text, or null when it is damaged or from a newer version.
function parse(text: string): Progress | null {
  try {
    const restored = fromData(JSON.parse(text));
    return restored.ok ? restored.progress : null;
  } catch {
    return null;
  }
}

export function load(store: Store | null): Progress {
  try {
    const text = store?.getItem(STORAGE_KEY);
    return (text ? parse(text) : null) ?? emptyProgress();
  } catch {
    return emptyProgress();
  }
}

// Loads progress as the page opens, and finds out whether the browser stores it. Text that
// cannot be read is left as it is, and copied so that it outlasts the next save.
// unreadable is that text, so that the player can be told and can copy it.
export function loadAtStart(store: Store | null): {
  progress: Progress;
  kept: boolean;
  unreadable?: string;
} {
  let unreadable: string | undefined;
  try {
    const text = store?.getItem(STORAGE_KEY);
    if (store && text && !parse(text)) {
      unreadable = text;
      store.setItem(UNREADABLE_KEY, text);
      return { progress: emptyProgress(), kept: true, unreadable };
    }
    const progress = load(store);
    return { progress, kept: save(store, progress) };
  } catch {
    return { progress: emptyProgress(), kept: false, ...(unreadable ? { unreadable } : {}) };
  }
}

// Gives false when the progress could not be kept, so the screen can say so.
export function save(store: Store | null, progress: Progress): boolean {
  try {
    if (!store) return false;
    store.setItem(STORAGE_KEY, JSON.stringify(progress));
    return true;
  } catch {
    return false;
  }
}
