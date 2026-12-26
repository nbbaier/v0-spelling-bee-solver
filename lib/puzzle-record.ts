import { allowedLetters } from "./letters";
import type { HintSlot, MatrixData } from "./types";

const GENERATION_DIGITS = /^\d+$/u;

/**
 * Reads the word-hash generation. A missing key, or a value written by an
 * older build, is generation 0 so the first write still matches.
 */
export function parseGeneration(value: unknown): number {
  if (typeof value === "number" && Number.isInteger(value) && value >= 0) {
    return value;
  }
  if (typeof value === "string" && GENERATION_DIGITS.test(value)) {
    return Number(value);
  }
  return 0;
}

/**
 * Keeps slot ids for prefixes that already exist, in occurrence order, so a
 * re-save does not detach entered words when the hint text is reordered.
 * New occurrences mint an id that does not collide with one already stored.
 */
export function reuseSlotIds(
  existing: readonly HintSlot[] | null,
  incoming: readonly HintSlot[]
): { removedIds: string[]; slots: HintSlot[] } {
  const queues = new Map<string, string[]>();
  const existingIds = new Set<string>();
  for (const slot of existing ?? []) {
    existingIds.add(slot.id);
    const queue = queues.get(slot.prefix) ?? [];
    queue.push(slot.id);
    queues.set(slot.prefix, queue);
  }

  const used = new Set<string>();
  const slots = incoming.map((slot) => {
    const reused = queues.get(slot.prefix)?.shift();
    if (reused) {
      used.add(reused);
      return { id: reused, prefix: slot.prefix, word: null };
    }
    let { id } = slot;
    if (used.has(id) || existingIds.has(id)) {
      let suffix = 0;
      id = `${slot.prefix}-${suffix}`;
      while (used.has(id) || existingIds.has(id)) {
        suffix += 1;
        id = `${slot.prefix}-${suffix}`;
      }
    }
    used.add(id);
    return { id, prefix: slot.prefix, word: null };
  });

  return {
    removedIds: [...existingIds].filter((id) => !used.has(id)),
    slots,
  };
}

/** Drops a center letter that is not one of the puzzle's letters. */
export function normalizeCenterLetter(matrix: MatrixData): MatrixData {
  const center = matrix.centerLetter?.trim().toUpperCase() ?? "";
  if (center.length === 0) {
    return { ...matrix, centerLetter: null };
  }
  const allowed = new Set(allowedLetters(matrix));
  return {
    ...matrix,
    centerLetter: allowed.has(center) ? center : null,
  };
}
