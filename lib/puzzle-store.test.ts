import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  listPuzzleDates,
  READ_COMPLETION_SCRIPT,
  savePuzzle,
} from "./puzzle-store";
import { redis } from "./redis";
import type { MatrixData } from "./types";

vi.mock("./redis", () => ({
  redis: { eval: vi.fn(), get: vi.fn(), hgetall: vi.fn(), smembers: vi.fn() },
}));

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
