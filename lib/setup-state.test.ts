import { describe, expect, it } from "vitest";
import { seedLetterSet, visibleCenterLetter } from "./setup-state";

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

describe("visibleCenterLetter", () => {
  it("hides a center letter that is no longer one of the options", () => {
    expect(visibleCenterLetter("R", ["D", "O", "N"])).toBeNull();
    expect(visibleCenterLetter("O", ["D", "O", "N"])).toBe("O");
  });
});
