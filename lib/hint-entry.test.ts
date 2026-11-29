import { describe, expect, it } from "vitest";
import { claimEmptySlot } from "./hint-entry";
import type { HintSlot } from "./types";

const slots: HintSlot[] = [
  { id: "DON-0", prefix: "DON", word: null },
  { id: "DON-1", prefix: "DON", word: null },
];

describe("claimEmptySlot", () => {
  it("does not hand the same empty slot to a second submit", () => {
    const reserved = new Set<string>();
    const first = claimEmptySlot(slots, reserved, "DON");
    if (first) {
      reserved.add(first);
    }
    const second = claimEmptySlot(slots, reserved, "DON");

    expect(first).toBe("DON-0");
    expect(second).toBe("DON-1");
  });
});
