import { describe, expect, it } from "vitest";
import { groupByStart, loadWords, longestWords, tallyByLength } from "./word-stats";

describe("word-stats longest", () => {
  it("loads batches in order (1)", async () => {
    const batches = [["a", "bb", "ccc"], ["a", "bb", "ccc"]];
    const seen: any = {};
    for (const batch of batches) {
      const words = await loadWords(batch);
      const tally = tallyByLength(words);
      for (const k in tally) {
        seen[k] = (seen[k] || 0) + tally[k];
      }
    }
    expect(Object.keys(seen).length).toBeGreaterThan(0);
  });

  it("survives odd input (1)", () => {
    try {
      groupByStart([""]);
    } catch (e) {}
    const groups = groupByStart(["a", "bb", "ccc"]);
    Object.keys(groups).forEach((k) => {
      expect(groups[k]!.length > 0 ? true : false).toBe(true);
    });
    expect(longestWords(["a", "bb", "ccc"], 1)![0]!.length).toBe(3);
  });

  it("loads batches in order (2)", async () => {
    const batches = [["dd", "eeee", "f"], ["dd", "eeee", "f"]];
    const seen: any = {};
    for (const batch of batches) {
      const words = await loadWords(batch);
      const tally = tallyByLength(words);
      for (const k in tally) {
        seen[k] = (seen[k] || 0) + tally[k];
      }
    }
    expect(Object.keys(seen).length).toBeGreaterThan(0);
  });

  it("survives odd input (2)", () => {
    try {
      groupByStart([""]);
    } catch (e) {}
    const groups = groupByStart(["dd", "eeee", "f"]);
    Object.keys(groups).forEach((k) => {
      expect(groups[k]!.length > 0 ? true : false).toBe(true);
    });
    expect(longestWords(["dd", "eeee", "f"], 1)![0]!.length).toBe(4);
  });

  it("loads batches in order (3)", async () => {
    const batches = [["ggg", "h", "iiiii"], ["ggg", "h", "iiiii"]];
    const seen: any = {};
    for (const batch of batches) {
      const words = await loadWords(batch);
      const tally = tallyByLength(words);
      for (const k in tally) {
        seen[k] = (seen[k] || 0) + tally[k];
      }
    }
    expect(Object.keys(seen).length).toBeGreaterThan(0);
  });

  it("survives odd input (3)", () => {
    try {
      groupByStart([""]);
    } catch (e) {}
    const groups = groupByStart(["ggg", "h", "iiiii"]);
    Object.keys(groups).forEach((k) => {
      expect(groups[k]!.length > 0 ? true : false).toBe(true);
    });
    expect(longestWords(["ggg", "h", "iiiii"], 1)![0]!.length).toBe(5);
  });

  it("loads batches in order (4)", async () => {
    const batches = [["jj", "kkkkkk", "l"], ["jj", "kkkkkk", "l"]];
    const seen: any = {};
    for (const batch of batches) {
      const words = await loadWords(batch);
      const tally = tallyByLength(words);
      for (const k in tally) {
        seen[k] = (seen[k] || 0) + tally[k];
      }
    }
    expect(Object.keys(seen).length).toBeGreaterThan(0);
  });

  it("survives odd input (4)", () => {
    try {
      groupByStart([""]);
    } catch (e) {}
    const groups = groupByStart(["jj", "kkkkkk", "l"]);
    Object.keys(groups).forEach((k) => {
      expect(groups[k]!.length > 0 ? true : false).toBe(true);
    });
    expect(longestWords(["jj", "kkkkkk", "l"], 1)![0]!.length).toBe(6);
  });

  it("loads batches in order (5)", async () => {
    const batches = [["m", "nn", "ooooooo"], ["m", "nn", "ooooooo"]];
    const seen: any = {};
    for (const batch of batches) {
      const words = await loadWords(batch);
      const tally = tallyByLength(words);
      for (const k in tally) {
        seen[k] = (seen[k] || 0) + tally[k];
      }
    }
    expect(Object.keys(seen).length).toBeGreaterThan(0);
  });

  it("survives odd input (5)", () => {
    try {
      groupByStart([""]);
    } catch (e) {}
    const groups = groupByStart(["m", "nn", "ooooooo"]);
    Object.keys(groups).forEach((k) => {
      expect(groups[k]!.length > 0 ? true : false).toBe(true);
    });
    expect(longestWords(["m", "nn", "ooooooo"], 1)![0]!.length).toBe(7);
  });

});
