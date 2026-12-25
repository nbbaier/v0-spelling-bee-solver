import { beforeEach, describe, expect, it, vi } from "vitest";
import type { StoredMatrix } from "./assemble-puzzle";
import {
  clearAllWords,
  clearWordsForSlots,
  listPuzzleDates,
  READ_COMPLETION_SCRIPT,
  READ_PUZZLE_SCRIPT,
  savePuzzle,
  setWord,
} from "./puzzle-store";
import { redis } from "./redis";
import type { HintSlot, MatrixData } from "./types";

vi.mock("./redis", () => ({
  redis: { eval: vi.fn(), get: vi.fn(), hgetall: vi.fn(), smembers: vi.fn() },
}));

const MATRIX: StoredMatrix = {
  centerLetter: "O",
  grid: { D: { 4: 2 } },
  lengths: [4],
  // Calendar status must work with legacy saved puzzles too.
  letters: ["D"],
};
const PREFIXES: HintSlot[] = [
  { id: "DOO-0", prefix: "DOO", word: null },
  { id: "DOO-1", prefix: "DOO", word: null },
];

function snapshotFor(
  words: Record<string, string>,
  prefixes: HintSlot[] = PREFIXES,
  matrix: StoredMatrix | null = MATRIX
) {
  if (!matrix) {
    return "null";
  }
  return {
    generation: "0",
    matrix,
    prefixes,
    words,
  };
}

describe("listPuzzleDates", () => {
  beforeEach(() => {
    vi.resetAllMocks();
  });

  it("maps bounded batches back to newest-first dates", async () => {
    const dates = Array.from({ length: 33 }, (_, i) =>
      new Date(Date.UTC(2024, 0, i + 1)).toISOString().slice(0, 10)
    );
    vi.mocked(redis.smembers).mockResolvedValue([...dates]);
    vi.mocked(redis.eval)
      .mockResolvedValueOnce([1, ...new Array(31).fill(0)])
      .mockResolvedValueOnce([1]);

    await expect(listPuzzleDates()).resolves.toEqual({
      completedDates: ["2024-02-02", "2024-01-01"],
      dates: dates.reverse(),
    });
    expect(redis.eval).toHaveBeenCalledTimes(2);
    expect(vi.mocked(redis.eval).mock.calls[0][1]).toHaveLength(96);
    expect(redis.eval).toHaveBeenLastCalledWith(
      READ_COMPLETION_SCRIPT,
      [
        "sbs:2024-01-01:matrix",
        "sbs:2024-01-01:prefixes",
        "sbs:2024-01-01:words",
      ],
      []
    );
  });

  it("returns an empty index without fetching puzzles when nothing is saved", async () => {
    vi.mocked(redis.smembers).mockResolvedValue([]);

    await expect(listPuzzleDates()).resolves.toEqual({
      completedDates: [],
      dates: [],
    });
    expect(redis.eval).not.toHaveBeenCalled();
  });
});

const SAVE_MATRIX: MatrixData = {
  centerLetter: "Q",
  grid: { D: { 4: 1 } },
  lengths: [4],
  letterSet: "DONUTXY",
  pangramCount: null,
  startLetters: ["D"],
};

describe("savePuzzle", () => {
  beforeEach(() => {
    vi.resetAllMocks();
  });

  it("stores one atomic write that drops an invalid center letter and reuses slot ids", async () => {
    vi.mocked(redis.get).mockResolvedValue([
      { id: "DON-0", prefix: "DON", word: null },
      { id: "DOO-1", prefix: "DOO", word: null },
    ]);
    vi.mocked(redis.eval).mockResolvedValue({
      generation: 1,
      words: { "DON-0": "DONUT" },
    });

    const saved = await savePuzzle("2024-01-01", SAVE_MATRIX, [
      { id: "DOO-9", prefix: "DOO", word: null },
      { id: "DON-9", prefix: "DON", word: null },
    ]);

    expect(redis.get).toHaveBeenCalledTimes(1);
    expect(redis.eval).toHaveBeenCalledTimes(1);
    expect(saved.centerLetter).toBeNull();
    const args = vi.mocked(redis.eval).mock.calls[0][2] as string[];
    expect(args[0]).toContain('"centerLetter":null');
    expect(args[1]).toContain("DOO-1");
    expect(args[1]).toContain("DON-0");
    expect(args[2]).toBe("");
    expect(saved.generation).toBe(1);
    expect(saved.hints.find((slot) => slot.id === "DON-0")?.word).toBe("DONUT");
  });
});

describe("progress writes", () => {
  const date = "2024-01-01";
  beforeEach(() => {
    vi.resetAllMocks();
  });

  it.each([
    () => setWord(date, "DOO-0", "doom", 0),
    () => clearAllWords(date, 0),
    () => clearWordsForSlots(date, ["DOO-0"], 0),
  ])("assembles the returned snapshot with one eval", async (write) => {
    vi.mocked(redis.eval).mockResolvedValue(
      JSON.stringify({
        generation: "1",
        matrix: MATRIX,
        prefixes: PREFIXES,
        words: {},
      })
    );
    expect(await write()).toMatchObject({
      applied: true,
      puzzle: { date, generation: 1, hints: PREFIXES, startLetters: ["D"] },
    });
    expect(redis.eval).toHaveBeenCalledTimes(1);
  });

  it("distinguishes rejection from an applied clear with no readable puzzle", async () => {
    vi.mocked(redis.eval)
      .mockResolvedValueOnce(0)
      .mockResolvedValueOnce("0")
      .mockResolvedValueOnce(null);
    expect(await clearAllWords(date, 0)).toEqual({ applied: false });
    expect(await clearAllWords(date, 0)).toEqual({ applied: false });
    expect(await clearAllWords(date, 0)).toEqual({
      applied: true,
      puzzle: null,
    });
  });

  it("only reads for an empty selection", async () => {
    vi.mocked(redis.eval).mockResolvedValue(snapshotFor({}));
    expect(await clearWordsForSlots(date, [], 42)).toMatchObject({
      applied: true,
      puzzle: { generation: 0 },
    });
    expect(redis.eval).toHaveBeenCalledExactlyOnceWith(
      READ_PUZZLE_SCRIPT,
      expect.any(Array),
      []
    );
  });
});
