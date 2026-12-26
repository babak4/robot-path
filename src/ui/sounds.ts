// Short sounds, made by the browser with no files. Off until the player switches them on.
import type { PlaybackState } from "./runState";
import type { Robot } from "../world";

export type Sound = "step" | "turn" | "error" | "success" | "level";

type Note = { pitch: number; at: number; length: number; wave: OscillatorType; loud: number };

const note = (pitch: number, at: number, length: number, wave: OscillatorType, loud: number) => ({
  pitch,
  at,
  length,
  wave,
  loud,
});

// Pitches in hertz, times in seconds.
const NOTES: Record<Sound, Note[]> = {
  step: [note(220, 0, 0.07, "triangle", 0.12)],
  turn: [note(330, 0, 0.05, "triangle", 0.1), note(415, 0.05, 0.05, "triangle", 0.1)],
  error: [note(196, 0, 0.14, "square", 0.05), note(147, 0.14, 0.2, "square", 0.05)],
  success: [note(523, 0, 0.12, "triangle", 0.15), note(784, 0.12, 0.25, "triangle", 0.15)],
  level: [523, 659, 784, 1047].map((pitch, index) =>
    note(pitch, index * 0.13, index === 3 ? 0.45 : 0.13, "triangle", 0.15),
  ),
};

let on = false;
let context: AudioContext | null = null;

export function switchSound(wanted: boolean) {
  on = wanted;
}

// Safari lets sound start only from a click or a key, so this is called straight from one.
export function wakeSound() {
  if (!on) return;
  try {
    context ??= new AudioContext();
    void context.resume().catch(() => {});
  } catch {
    // No sound, then.
  }
}

// A browser with no sound, or that blocks it, must not stop the game.
export function playSound(sound: Sound) {
  if (!on) return;
  wakeSound();
  if (!context) return;
  try {
    const start = context.currentTime + 0.01;
    for (const { pitch, at, length, wave, loud } of NOTES[sound]) {
      const voice = context.createOscillator();
      const volume = context.createGain();
      voice.type = wave;
      voice.frequency.value = pitch;
      // Fades to almost nothing, so that it does not click as it stops.
      volume.gain.setValueAtTime(loud, start + at);
      volume.gain.exponentialRampToValueAtTime(0.0001, start + at + length);
      voice.connect(volume).connect(context.destination);
      voice.start(start + at);
      voice.stop(start + at + length);
    }
  } catch {
    // No sound, then.
  }
}

// The sound of what has just come on screen. finishesLevel: solving this ends the level.
export function soundFor(
  { attempt, shown }: Pick<PlaybackState, "attempt" | "shown">,
  start: Robot,
  finishesLevel: boolean,
): Sound | null {
  if (!attempt) return null;
  if (attempt.kind === "rejected") return "error";
  const { frames, outcome } = attempt;
  if (shown === frames.length) {
    if (!outcome.reached) return "error";
    return finishesLevel ? "level" : "success";
  }
  const now = frames[shown - 1]?.robot;
  if (!now) return null;
  const before = frames[shown - 2]?.robot ?? start;
  if (now.x !== before.x || now.y !== before.y) return "step";
  return now.facing === before.facing ? null : "turn";
}
