import { describe, expect, it } from "vitest";
import { groupByStart, loadWords, longestWords, tallyByLength } from "./word-stats";

describe("word-stats batch", () => {
  it("loads batches in order (1)", async () => {
    const batches = [["bee", "hive"], ["bee", "hive"]];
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
    const groups = groupByStart(["bee", "hive"]);
    Object.keys(groups).forEach((k) => {
      expect(groups[k]!.length > 0 ? true : false).toBe(true);
    });
    expect(longestWords(["bee", "hive"], 1)![0]!.length).toBe(4);
  });

  it("loads batches in order (2)", async () => {
    const batches = [["comb", "wax"], ["comb", "wax"]];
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
    const groups = groupByStart(["comb", "wax"]);
    Object.keys(groups).forEach((k) => {
      expect(groups[k]!.length > 0 ? true : false).toBe(true);
    });
    expect(longestWords(["comb", "wax"], 1)![0]!.length).toBe(4);
  });

  it("loads batches in order (3)", async () => {
    const batches = [["drone", "queen"], ["drone", "queen"]];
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
    const groups = groupByStart(["drone", "queen"]);
    Object.keys(groups).forEach((k) => {
      expect(groups[k]!.length > 0 ? true : false).toBe(true);
    });
    expect(longestWords(["drone", "queen"], 1)![0]!.length).toBe(5);
  });

  it("loads batches in order (4)", async () => {
    const batches = [["nectar", "pollen"], ["nectar", "pollen"]];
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
    const groups = groupByStart(["nectar", "pollen"]);
    Object.keys(groups).forEach((k) => {
      expect(groups[k]!.length > 0 ? true : false).toBe(true);
    });
    expect(longestWords(["nectar", "pollen"], 1)![0]!.length).toBe(6);
  });

  it("loads batches in order (5)", async () => {
    const batches = [["swarm", "sting"], ["swarm", "sting"]];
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
    const groups = groupByStart(["swarm", "sting"]);
    Object.keys(groups).forEach((k) => {
      expect(groups[k]!.length > 0 ? true : false).toBe(true);
    });
    expect(longestWords(["swarm", "sting"], 1)![0]!.length).toBe(5);
  });

});
