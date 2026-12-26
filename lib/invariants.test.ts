import { existsSync, readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it, vi } from "vitest";
import {
  clearAllWordsAction,
  clearWordsForSlotsAction,
  deletePuzzleAction,
  fetchPuzzleByDateAction,
  savePuzzleAction,
  setWordAction,
} from "@/app/actions";
import { GET as getPuzzleRoute } from "@/app/api/puzzle/route";
import {
  clearAllWords,
  clearWordsForSlots,
  deletePuzzle,
  getPuzzle,
  savePuzzle,
  setWord,
} from "@/lib/puzzle-store";
import { isRealIsoDate } from "./puzzle-date";

vi.mock("@/lib/puzzle-store", () => ({
  clearAllWords: vi.fn(),
  clearWordsForSlots: vi.fn(),
  deletePuzzle: vi.fn(),
  getPuzzle: vi.fn(),
  savePuzzle: vi.fn(),
  setWord: vi.fn(),
}));

const REPO_ROOT = resolve(import.meta.dirname, "..");
const SERVER_ONLY_IMPORT_RE = /^import "server-only";/mu;
const SOURCE_FILE_RE = /\.(?:ts|tsx|js|jsx|mjs)$/u;
const DOC_REF_RE =
  /\b(?:GLOSSARY\.md|CODING_STANDARDS\.md|docs\/[A-Za-z0-9_./-]+\.md|scripts\/README\.md)\b/gu;

const INVALID_PUZZLE_IDS = [
  "",
  "2026-99-99",
  "20260101",
  "../etc/passwd",
  "sample ",
  "2026-02-30",
];

describe("boundary validation invariants", () => {
  it.each(INVALID_PUZZLE_IDS)(
    "rejects invalid puzzle id %j across all mutation actions",
    async (id) => {
      await expect(
        savePuzzleAction(
          id,
          {
            centerLetter: "R",
            grid: {},
            lengths: [],
            letterSet: "RDGINOW",
            pangramCount: 1,
            startLetters: [],
          },
          []
        )
      ).rejects.toThrow("Invalid puzzle id");
      await expect(setWordAction(id, "DRO-0", "DROWN", 0)).rejects.toThrow(
        "Invalid puzzle id"
      );
      await expect(deletePuzzleAction(id)).rejects.toThrow("Invalid puzzle id");
      await expect(clearAllWordsAction(id, 0)).rejects.toThrow(
        "Invalid puzzle id"
      );
      await expect(clearWordsForSlotsAction(id, ["DRO-0"], 0)).rejects.toThrow(
        "Invalid puzzle id"
      );

      expect(savePuzzle).not.toHaveBeenCalled();
      expect(setWord).not.toHaveBeenCalled();
      expect(deletePuzzle).not.toHaveBeenCalled();
      expect(clearAllWords).not.toHaveBeenCalled();
      expect(clearWordsForSlots).not.toHaveBeenCalled();
    }
  );

  it("rejects out-of-range and malformed dates in fetchPuzzleByDateAction", async () => {
    const results = await Promise.all(
      ["2018-05-08", "2099-01-01", "not-a-date", ""].map((bad) =>
        fetchPuzzleByDateAction(bad)
      )
    );
    for (const result of results) {
      expect(result.ok).toBe(false);
    }
  });

  it.each(["", "2026-99-99", "20260101"])(
    "returns 400 from GET /api/puzzle for invalid date %j",
    async (date) => {
      const url = date
        ? `http://localhost/api/puzzle?date=${encodeURIComponent(date)}`
        : "http://localhost/api/puzzle";
      const res = await getPuzzleRoute(new Request(url));
      expect(res.status).toBe(400);
      expect(getPuzzle).not.toHaveBeenCalled();
    }
  );
});

describe("architecture and security invariants", () => {
  it("keeps top-level app/ routes disjoint from YYYY-MM-DD date slugs", () => {
    const entries = readdirSync(resolve(REPO_ROOT, "app"), {
      withFileTypes: true,
    });
    const dateLike = entries
      .filter((entry) => entry.isDirectory() && isRealIsoDate(entry.name))
      .map((entry) => entry.name);
    expect(dateLike).toEqual([]);
  });

  it("keeps server-only guards on NYT fetcher and Redis store", () => {
    const nytSrc = readFileSync(resolve(REPO_ROOT, "lib/nyt.ts"), "utf8");
    const storeSrc = readFileSync(
      resolve(REPO_ROOT, "lib/puzzle-store.ts"),
      "utf8"
    );
    expect(nytSrc).toMatch(SERVER_ONLY_IMPORT_RE);
    expect(storeSrc).toMatch(SERVER_ONLY_IMPORT_RE);
  });

  it("never exposes GITHUB_FEEDBACK_TOKEN via NEXT_PUBLIC_", () => {
    const dirs = ["app", "components", "hooks", "lib"];
    const exposed: string[] = [];
    for (const dir of dirs) {
      const absDir = resolve(REPO_ROOT, dir);
      const stack = [absDir];
      while (stack.length > 0) {
        const current = stack.pop();
        if (!current) {
          continue;
        }
        for (const entry of readdirSync(current, { withFileTypes: true })) {
          const full = resolve(current, entry.name);
          if (entry.isDirectory()) {
            stack.push(full);
          } else if (
            SOURCE_FILE_RE.test(entry.name) &&
            !entry.name.endsWith(".test.ts") &&
            readFileSync(full, "utf8").includes(
              "NEXT_PUBLIC_GITHUB_FEEDBACK_TOKEN"
            )
          ) {
            exposed.push(full);
          }
        }
      }
    }
    expect(exposed).toEqual([]);
  });

  it("has no dangling references to deleted markdown docs in source code", () => {
    const dirs = ["app", "components", "hooks", "lib", "scripts"];
    const dangling: string[] = [];
    for (const dir of dirs) {
      const absDir = resolve(REPO_ROOT, dir);
      const stack = [absDir];
      while (stack.length > 0) {
        const current = stack.pop();
        if (!current) {
          continue;
        }
        for (const entry of readdirSync(current, { withFileTypes: true })) {
          const full = resolve(current, entry.name);
          if (entry.isDirectory()) {
            stack.push(full);
          } else if (
            SOURCE_FILE_RE.test(entry.name) &&
            entry.name !== "invariants.test.ts"
          ) {
            const content = readFileSync(full, "utf8");
            for (const [target] of content.matchAll(DOC_REF_RE)) {
              if (!existsSync(resolve(REPO_ROOT, target))) {
                dangling.push(`${full}: ${target}`);
              }
            }
          }
        }
      }
    }
    expect(dangling).toEqual([]);
  });
});
