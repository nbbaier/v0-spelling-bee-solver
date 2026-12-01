import type { HintSlot } from "./types";

/**
 * The next empty slot for a prefix, skipping slots a submit has already
 * claimed but whose entered word is not in the rendered puzzle yet.
 */
export function claimEmptySlot(
  slots: readonly HintSlot[],
  reserved: ReadonlySet<string>,
  prefix: string
): string | null {
  const slot = slots.find(
    (candidate) =>
      candidate.prefix === prefix &&
      !candidate.word &&
      !reserved.has(candidate.id)
  );
  return slot?.id ?? null;
}
