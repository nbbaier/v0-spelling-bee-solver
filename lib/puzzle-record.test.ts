import { describe, expect, it } from "vitest";
import {
  normalizeCenterLetter,
  parseGeneration,
  reuseSlotIds,
} from "./puzzle-record";
import type { HintSlot, MatrixData } from "./types";

const matrix = (centerLetter: string | null): MatrixData => ({
  centerLetter,
  grid: { D: { 4: 1 } },
  lengths: [4],
  letterSet: "DONUTXY",
  pangramCount: null,
  startLetters: ["D"],
});

describe("parseGeneration", () => {
  it("treats a missing or legacy value as generation 0", () => {
    expect(parseGeneration(null)).toBe(0);
    expect(parseGeneration(undefined)).toBe(0);
    expect(parseGeneration(["DON-0"])).toBe(0);
  });

  it("reads a numeric or decimal string generation", () => {
    expect(parseGeneration(4)).toBe(4);
    expect(parseGeneration("4")).toBe(4);
  });
});

describe("reuseSlotIds", () => {
  it("keeps stored ids when the same prefixes are pasted in another order", () => {
    const existing: HintSlot[] = [
      { id: "DON-0", prefix: "DON", word: null },
      { id: "DOO-1", prefix: "DOO", word: null },
    ];
    const incoming: HintSlot[] = [
      { id: "DOO-0", prefix: "DOO", word: null },
      { id: "DON-1", prefix: "DON", word: null },
    ];

    const { removedIds, slots } = reuseSlotIds(existing, incoming);

    expect(slots.map((slot) => slot.id)).toEqual(["DOO-1", "DON-0"]);
    expect(removedIds).toEqual([]);
  });

  it("drops ids for prefixes the new definition removes", () => {
    const existing: HintSlot[] = [
      { id: "DON-0", prefix: "DON", word: null },
      { id: "ZOO-2", prefix: "ZOO", word: null },
    ];
    const incoming: HintSlot[] = [{ id: "DON-0", prefix: "DON", word: null }];

    expect(reuseSlotIds(existing, incoming).removedIds).toEqual(["ZOO-2"]);
  });
});

describe("normalizeCenterLetter", () => {
  it("keeps a center letter that belongs to the puzzle", () => {
    expect(normalizeCenterLetter(matrix("o")).centerLetter).toBe("O");
  });

  it("drops a center letter that is not in the letter set or the grid", () => {
    expect(normalizeCenterLetter(matrix("Q")).centerLetter).toBeNull();
  });
});
