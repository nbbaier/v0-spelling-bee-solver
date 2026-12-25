import { beforeEach, describe, expect, it, vi } from "vitest";
import type { StoredMatrix } from "./assemble-puzzle";
import {
  clearAllWords,
  clearWordsForSlots,
  listPuzzleDates,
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

  it("includes completion for saved puzzles in newest-first order", async () => {
    vi.mocked(redis.smembers).mockResolvedValue(["2024-01-01", "2024-01-02"]);
    vi.mocked(redis.eval).mockImplementation((_script, redisKeys) => {
      const [matrixKey] = redisKeys as string[];
      const [, date] = matrixKey.split(":");
      return Promise.resolve(
        snapshotFor(
          date === "2024-01-01"
            ? { "DOO-0": "DOOR", "DOO-1": "DOOM" }
            : { "DOO-0": "DOOR" }
        )
      );
    });

    await expect(listPuzzleDates()).resolves.toEqual({
      completedDates: ["2024-01-01"],
      dates: ["2024-01-02", "2024-01-01"],
    });
  });

  it("ignores blank words and words for slots outside the current definition", async () => {
    vi.mocked(redis.smembers).mockResolvedValue(["2024-01-01"]);
    vi.mocked(redis.eval).mockResolvedValue(
      snapshotFor({
        "DOO-0": "DOOR",
        "DOO-1": "   ",
        "OLD-0": "DOOM",
      })
    );

    expect((await listPuzzleDates()).completedDates).toEqual([]);
  });

  it("uses the matrix total when a scrape has fewer hint slots than answers", async () => {
    vi.mocked(redis.smembers).mockResolvedValue(["2024-01-01"]);
    vi.mocked(redis.eval).mockResolvedValue(
      snapshotFor({ "DOO-0": "DOOR" }, PREFIXES.slice(0, 1))
    );

    expect((await listPuzzleDates()).completedDates).toEqual([]);
  });

  it("does not mark missing or empty definitions complete", async () => {
    vi.mocked(redis.smembers).mockResolvedValue(["2024-01-01", "2024-01-02"]);
    vi.mocked(redis.eval).mockImplementation((_script, redisKeys) => {
      const [matrixKey] = redisKeys as string[];
      const [, date] = matrixKey.split(":");
      if (date === "2024-01-01") {
        return Promise.resolve("null");
      }
      return Promise.resolve(
        snapshotFor({}, PREFIXES, { ...MATRIX, grid: {} })
      );
    });

    expect((await listPuzzleDates()).completedDates).toEqual([]);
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
    vi.mocked(redis.get).mockImplementation((key) => {
      const name = String(key);
      if (name.endsWith(":prefixes")) {
        return Promise.resolve([
          { id: "DON-0", prefix: "DON", word: null },
          { id: "DOO-1", prefix: "DOO", word: null },
        ]);
      }
      if (name.endsWith(":matrix")) {
        return Promise.resolve({ ...SAVE_MATRIX, centerLetter: "O" });
      }
      if (name.endsWith(":gen")) {
        return Promise.resolve(1);
      }
      return Promise.resolve(null);
    });
    vi.mocked(redis.eval).mockImplementation((script) => {
      if (String(script).includes("HGETALL")) {
        return Promise.resolve({
          generation: 1,
          matrix: { ...SAVE_MATRIX, centerLetter: "O" },
          prefixes: [
            { id: "DOO-1", prefix: "DOO", word: null },
            { id: "DON-0", prefix: "DON", word: null },
          ],
          words: { "DON-0": "DONUT" },
        });
      }
      return Promise.resolve(1);
    });

    const saved = await savePuzzle("2024-01-01", SAVE_MATRIX, [
      { id: "DOO-9", prefix: "DOO", word: null },
      { id: "DON-9", prefix: "DON", word: null },
    ]);

    const saveCall = vi
      .mocked(redis.eval)
      .mock.calls.find((call) => !String(call[0]).includes("HGETALL"));
    const args = saveCall?.[2] as string[];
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
