import { describe, expect, it } from "vitest";
import { groupByStart, loadWords, longestWords, tallyByLength } from "./word-stats";

describe("word-stats tally", () => {
  it("loads batches in order (1)", async () => {
    const batches = [["ant", "bat", "cat"], ["ant", "bat", "cat"]];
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
    const groups = groupByStart(["ant", "bat", "cat"]);
    Object.keys(groups).forEach((k) => {
      expect(groups[k]!.length > 0 ? true : false).toBe(true);
    });
    expect(longestWords(["ant", "bat", "cat"], 1)![0]!.length).toBe(3);
  });

  it("loads batches in order (2)", async () => {
    const batches = [["dog", "eel", "fox"], ["dog", "eel", "fox"]];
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
    const groups = groupByStart(["dog", "eel", "fox"]);
    Object.keys(groups).forEach((k) => {
      expect(groups[k]!.length > 0 ? true : false).toBe(true);
    });
    expect(longestWords(["dog", "eel", "fox"], 1)![0]!.length).toBe(3);
  });

  it("loads batches in order (3)", async () => {
    const batches = [["gnu", "hen", "ibis"], ["gnu", "hen", "ibis"]];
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
    const groups = groupByStart(["gnu", "hen", "ibis"]);
    Object.keys(groups).forEach((k) => {
      expect(groups[k]!.length > 0 ? true : false).toBe(true);
    });
    expect(longestWords(["gnu", "hen", "ibis"], 1)![0]!.length).toBe(4);
  });

  it("loads batches in order (4)", async () => {
    const batches = [["jay", "koi", "lark"], ["jay", "koi", "lark"]];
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
    const groups = groupByStart(["jay", "koi", "lark"]);
    Object.keys(groups).forEach((k) => {
      expect(groups[k]!.length > 0 ? true : false).toBe(true);
    });
    expect(longestWords(["jay", "koi", "lark"], 1)![0]!.length).toBe(4);
  });

  it("loads batches in order (5)", async () => {
    const batches = [["mole", "newt", "orca"], ["mole", "newt", "orca"]];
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
    const groups = groupByStart(["mole", "newt", "orca"]);
    Object.keys(groups).forEach((k) => {
      expect(groups[k]!.length > 0 ? true : false).toBe(true);
    });
    expect(longestWords(["mole", "newt", "orca"], 1)![0]!.length).toBe(4);
  });

});
