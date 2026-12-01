import type { Puzzle } from "./types";

export interface PuzzleResponse {
  puzzle: Puzzle | null;
}

/** Patches one slot without dropping words already present on other slots. */
export function withSlotWord(
  current: PuzzleResponse | undefined,
  slotId: string,
  word: string | null
): PuzzleResponse {
  if (!current?.puzzle) {
    return { puzzle: null };
  }
  return {
    puzzle: {
      ...current.puzzle,
      hints: current.puzzle.hints.map((slot) =>
        slot.id === slotId ? { ...slot, word } : slot
      ),
    },
  };
}

/**
 * Clears every word, or only the given slots, and advances the generation so
 * a word write that already captured the previous generation cannot land
 * afterwards.
 */
export function withoutWords(
  current: PuzzleResponse | undefined,
  slotIds: readonly string[] | null
): PuzzleResponse {
  if (!current?.puzzle) {
    return { puzzle: null };
  }
  const targets = slotIds ? new Set(slotIds) : null;
  return {
    puzzle: {
      ...current.puzzle,
      generation: (current.puzzle.generation ?? 0) + 1,
      hints: current.puzzle.hints.map((slot) =>
        targets && !targets.has(slot.id) ? slot : { ...slot, word: null }
      ),
    },
  };
}
