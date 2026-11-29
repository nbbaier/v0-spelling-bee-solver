import { describe, expect, it } from "vitest";
import { withoutWords, withSlotWord } from "./puzzle-view";
import type { Puzzle } from "./types";

const puzzle: Puzzle = {
  centerLetter: "O",
  date: "2024-01-01",
  generation: 2,
  grid: { D: { 4: 2 } },
  hints: [
    { id: "DON-0", prefix: "DON", word: null },
    { id: "DOO-0", prefix: "DOO", word: null },
  ],
  lengths: [4],
  letterSet: "DONUTXY",
  pangramCount: null,
  startLetters: ["D"],
};

describe("withSlotWord", () => {
  it("stacks a second slot onto the first instead of replacing the puzzle", () => {
    const first = withSlotWord({ puzzle }, "DON-0", "DONUT");
    const second = withSlotWord(first, "DOO-0", "DOOM");

    expect(second.puzzle?.hints.map((slot) => slot.word)).toEqual([
      "DONUT",
      "DOOM",
    ]);
    expect(second.puzzle?.generation).toBe(2);
  });
});

describe("withoutWords", () => {
  it("clears the words and advances the generation", () => {
    const filled = withSlotWord({ puzzle }, "DON-0", "DONUT");
    const cleared = withoutWords(filled, null);

    expect(cleared.puzzle?.hints.every((slot) => slot.word === null)).toBe(
      true
    );
    expect(cleared.puzzle?.generation).toBe(3);
  });
});
