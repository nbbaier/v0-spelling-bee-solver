import { describe, expect, it } from "vitest";
import { routeEntryDecision, solverPhase } from "./solver-phase";

const ready = {
  datesReady: true,
  evaluated: false,
  hasPuzzle: false,
  isLoading: false,
  isSample: false,
  puzzleError: false,
};

describe("routeEntryDecision", () => {
  it("fetches a date whose body is missing even when the date index lists it", () => {
    expect(routeEntryDecision(ready)).toBe("fetch");
  });

  it("waits when the puzzle request failed instead of treating it as unsaved", () => {
    expect(routeEntryDecision({ ...ready, puzzleError: true })).toBe("wait");
  });

  it("does not fetch again after the entry was decided or when a puzzle is loaded", () => {
    expect(routeEntryDecision({ ...ready, evaluated: true })).toBe("skip");
    expect(routeEntryDecision({ ...ready, hasPuzzle: true })).toBe("skip");
    expect(routeEntryDecision({ ...ready, isSample: true })).toBe("skip");
  });
});

describe("solverPhase", () => {
  it("shows a retry for a failed load and the setup form only for a real absence", () => {
    expect(
      solverPhase({ hasPuzzle: false, isLoading: false, puzzleError: true })
    ).toBe("error");
    expect(
      solverPhase({ hasPuzzle: false, isLoading: false, puzzleError: false })
    ).toBe("setup");
  });
});
