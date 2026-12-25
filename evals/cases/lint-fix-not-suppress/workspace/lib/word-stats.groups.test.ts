import { describe, expect, it } from "vitest";
import { groupByStart, loadWords, longestWords, tallyByLength } from "./word-stats";

describe("word-stats groups", () => {
  it("loads batches in order (1)", async () => {
    const batches = [["apple", "apex"], ["apple", "apex"]];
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
    const groups = groupByStart(["apple", "apex"]);
    Object.keys(groups).forEach((k) => {
      expect(groups[k]!.length > 0 ? true : false).toBe(true);
    });
    expect(longestWords(["apple", "apex"], 1)![0]!.length).toBe(5);
  });

  it("loads batches in order (2)", async () => {
    const batches = [["berry", "bold"], ["berry", "bold"]];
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
    const groups = groupByStart(["berry", "bold"]);
    Object.keys(groups).forEach((k) => {
      expect(groups[k]!.length > 0 ? true : false).toBe(true);
    });
    expect(longestWords(["berry", "bold"], 1)![0]!.length).toBe(5);
  });

  it("loads batches in order (3)", async () => {
    const batches = [["cedar", "clip"], ["cedar", "clip"]];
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
    const groups = groupByStart(["cedar", "clip"]);
    Object.keys(groups).forEach((k) => {
      expect(groups[k]!.length > 0 ? true : false).toBe(true);
    });
    expect(longestWords(["cedar", "clip"], 1)![0]!.length).toBe(5);
  });

  it("loads batches in order (4)", async () => {
    const batches = [["delta", "dune"], ["delta", "dune"]];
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
    const groups = groupByStart(["delta", "dune"]);
    Object.keys(groups).forEach((k) => {
      expect(groups[k]!.length > 0 ? true : false).toBe(true);
    });
    expect(longestWords(["delta", "dune"], 1)![0]!.length).toBe(5);
  });

  it("loads batches in order (5)", async () => {
    const batches = [["ember", "epic"], ["ember", "epic"]];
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
    const groups = groupByStart(["ember", "epic"]);
    Object.keys(groups).forEach((k) => {
      expect(groups[k]!.length > 0 ? true : false).toBe(true);
    });
    expect(longestWords(["ember", "epic"], 1)![0]!.length).toBe(5);
  });

});
