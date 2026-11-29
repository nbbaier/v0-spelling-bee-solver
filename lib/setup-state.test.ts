import { describe, expect, it } from "vitest";
import {
  centerLetterChoices,
  dateSelectAction,
  seedLetterSet,
  visibleCenterLetter,
} from "./setup-state";

describe("seedLetterSet", () => {
  it("seeds an empty field from the pasted grid once", () => {
    const seeded = seedLetterSet("", "DOR", "");

    expect(seeded).toEqual({ letterSet: "DOR", seededKey: "DOR" });
  });

  it("leaves a cleared field empty until the grid itself changes", () => {
    const cleared = seedLetterSet("", "DOR", "DOR");

    expect(cleared.letterSet).toBe("");
  });

  it("does not replace a set the user or a fetch already filled", () => {
    const kept = seedLetterSet("DONUTXY", "DOR", "");

    expect(kept.letterSet).toBe("DONUTXY");
  });
});

describe("centerLetterChoices", () => {
  it("offers only start letters until the letter set is complete", () => {
    expect(centerLetterChoices("DX", ["D"], false)).toEqual(["D"]);
    expect(centerLetterChoices("DONUTXY", ["D"], true)).toEqual([
      "D",
      "O",
      "N",
      "U",
      "T",
      "X",
      "Y",
    ]);
  });
});

describe("dateSelectAction", () => {
  it("fetches a listed date when the body is missing", () => {
    expect(dateSelectAction("2024-01-01", ["2024-01-01"], true)).toBe("fetch");
    expect(dateSelectAction("2024-01-01", ["2024-01-01"], false)).toBe(
      "navigate"
    );
    expect(dateSelectAction("2024-01-02", ["2024-01-01"], false)).toBe("fetch");
  });
});

describe("visibleCenterLetter", () => {
  it("hides a center letter that is no longer one of the options", () => {
    expect(visibleCenterLetter("R", ["D", "O", "N"])).toBeNull();
    expect(visibleCenterLetter("O", ["D", "O", "N"])).toBe("O");
  });
});
