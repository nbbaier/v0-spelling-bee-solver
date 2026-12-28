// @vitest-environment happy-dom

import { act, useCallback, useEffect } from "react";
import { createRoot } from "react-dom/client";
import { SWRConfig } from "swr";
import { beforeEach, describe, expect, it, it as test, vi } from "vitest";
import { HintsList } from "@/components/hints-list";
import type { Puzzle } from "@/lib/types";
import { usePuzzle } from "./use-puzzle";

(
  globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const setWordAction = vi.fn();
const savePuzzleAction = vi.fn();
const deletePuzzleAction = vi.fn();
const clearAllWordsAction = vi.fn();
const clearWordsForSlotsAction = vi.fn();

vi.mock("@/app/actions", () => ({
  clearAllWordsAction: (...args: unknown[]) => clearAllWordsAction(...args),
  clearWordsForSlotsAction: (...args: unknown[]) =>
    clearWordsForSlotsAction(...args),
  deletePuzzleAction: (...args: unknown[]) => deletePuzzleAction(...args),
  savePuzzleAction: (...args: unknown[]) => savePuzzleAction(...args),
  setWordAction: (...args: unknown[]) => setWordAction(...args),
}));

const BASE: Puzzle = {
  centerLetter: "O",
  date: "2024-01-01",
  grid: { D: { 4: 2 } },
  hints: [
    { id: "DON-0", prefix: "DON", word: null },
    { id: "DOO-0", prefix: "DOO", word: null },
  ],
  lengths: [4],
  letterSet: "DONUTXYZ",
  pangramCount: null,
  startLetters: ["D"],
};

function puzzleWith(words: Record<string, string>): Puzzle {
  return {
    ...BASE,
    hints: BASE.hints.map((slot) => ({
      ...slot,
      word: words[slot.id] ?? null,
    })),
  };
}

describe("usePuzzle overlapping word entry", () => {
  let words: Record<string, string>;
  let generation: number;
  let api: ReturnType<typeof usePuzzle> | null;
  let writeGate: Promise<void>;

  // Hold the first response until React has processed both optimistic edits.
  async function overlap(start: () => (Promise<void> | undefined)[]) {
    const gate = Promise.withResolvers<void>();
    writeGate = gate.promise;
    let pending: Promise<unknown> | undefined;
    await act(() => {
      pending = Promise.all(start());
    });
    const started = {
      clears: clearAllWordsAction.mock.calls.length,
      words: setWordAction.mock.calls.length,
    };
    await act(async () => {
      gate.resolve();
      await pending;
    });
    return started;
  }

  beforeEach(() => {
    writeGate = Promise.resolve();
    words = {};
    generation = 0;
    api = null;
    setWordAction.mockReset();
    clearAllWordsAction.mockReset();
    setWordAction.mockImplementation(
      async (
        _date: unknown,
        slotId: string,
        word: string | null,
        observed: number
      ) => {
        await writeGate;
        if (observed !== generation) {
          return { applied: false };
        }
        if (word) {
          words[slotId] = word;
        } else {
          delete words[slotId];
        }
        return { applied: true, puzzle: { ...puzzleWith(words), generation } };
      }
    );
    clearAllWordsAction.mockImplementation(
      async (_date: unknown, observed: number) => {
        await writeGate;
        if (observed !== generation) {
          return { applied: false };
        }
        words = {};
        generation += 1;
        return { applied: true, puzzle: { ...puzzleWith(words), generation } };
      }
    );
    vi.stubGlobal(
      "fetch",
      vi.fn((url: string) => {
        if (String(url).includes("/dates")) {
          return Response.json({
            completedDates: [],
            dates: ["2024-01-01"],
          });
        }
        return Response.json({
          puzzle: { ...puzzleWith(words), generation },
        });
      })
    );
  });

  it.each([true, false])(
    "reuses the dates index across queued edits (loaded before first write: %s)",
    async (loaded) => {
      const initial = Promise.withResolvers<Response>();
      const first = Promise.withResolvers<void>();
      const other = "2024-01-02";
      const index = { completedDates: [other], dates: [BASE.date, other] };
      let reads = 0;
      vi.stubGlobal("fetch", (url: string) => {
        if (url.endsWith("/dates")) {
          reads += 1;
          return reads === 1 ? initial.promise : Response.json(index);
        }
        return Response.json({ puzzle: url.endsWith(other) ? null : BASE });
      });
      setWordAction.mockImplementationOnce(async () => {
        await first.promise;
        words["DON-0"] = "DONUT";
        return { applied: true, puzzle: puzzleWith(words) };
      });
      const root = createRoot(document.createElement("div"));
      let calendar: string[] = [];
      function Probe() {
        const next = usePuzzle(BASE.date);
        const sibling = usePuzzle(other);
        useEffect(() => {
          api = next;
          calendar = sibling.completedDates;
        });
        return null;
      }
      try {
        await act(() => {
          root.render(
            <SWRConfig value={{ provider: () => new Map() }}>
              <Probe />
            </SWRConfig>
          );
        });
        expect(api?.datesReady).toBe(false);
        let pending: Promise<unknown> | undefined;
        await act(() => {
          pending = Promise.all([
            api?.setWord("DON-0", "DONUT"),
            api?.setWord("DOO-0", "DOOM"),
          ]);
          if (loaded) {
            initial.resolve(Response.json(index));
          }
        });
        expect(setWordAction).toHaveBeenCalledTimes(1);
        // Nothing is listed until the index arrives.
        expect(api?.completedDates.includes(BASE.date)).toBe(loaded);
        expect(calendar).toEqual(loaded ? [other] : []);
        await act(async () => {
          first.resolve();
          await pending;
          if (!loaded) {
            initial.resolve(Response.json(index));
          }
        });
        expect(reads).toBe(loaded ? 1 : 2);
        expect(calendar).toEqual([other, BASE.date]);
      } finally {
        await act(() => root.unmount());
      }
    }
  );

  it.each([
    [null, "", ""],
    [null, "   ", ""],
    ["DONUT", "DONUT", "DONUT"],
    ["DONUT", " donut ", "DONUT"],
    ["DONUT", " donny ", "DONNY"],
    ["DONUT", "", ""],
  ] as const)("blurs %j edited to %j", async (stored, draft, expected) => {
    if (stored) {
      words["DON-0"] = stored;
    }
    const container = document.createElement("div");
    document.body.append(container);
    const root = createRoot(container);
    let pending: Promise<void> | undefined;
    function Probe() {
      const { puzzle, setWord } = usePuzzle(BASE.date);
      const save = useCallback(
        (id: string, word: string | null) => {
          pending = setWord(id, word);
          return pending;
        },
        [setWord]
      );
      return (
        puzzle && (
          <HintsList
            allowedLetters={[...BASE.letterSet]}
            availableLengthsByLetter={{}}
            centerLetter={BASE.centerLetter}
            hints={puzzle.hints}
            letterSet={BASE.letterSet}
            onClearWords={vi.fn()}
            onSetWord={save}
          />
        )
      );
    }
    try {
      await act(() => {
        root.render(
          <SWRConfig value={{ provider: () => new Map() }}>
            <Probe />
          </SWRConfig>
        );
      });
      const input = container.querySelector<HTMLInputElement>(
        'input[aria-label="DON word"]'
      );
      if (!input) {
        throw new Error("Missing hint");
      }
      await act(() => {
        input.focus();
        Object.getOwnPropertyDescriptor(
          HTMLInputElement.prototype,
          "value"
        )?.set?.call(input, draft);
        input.dispatchEvent(new Event("input", { bubbles: true }));
      });
      await act(async () => {
        input.blur();
        await pending;
      });
      const unchanged = expected === (stored ?? "");
      expect(setWordAction.mock.calls).toEqual(
        unchanged ? [] : [[BASE.date, "DON-0", expected || null, 0]]
      );
      expect(input.value).toBe(expected);
    } finally {
      await act(() => root.unmount());
      container.remove();
    }
  });

  it("keeps both words when two slots are saved before either request finishes", async () => {
    const container = document.createElement("div");
    const root = createRoot(container);
    function Probe() {
      const next = usePuzzle("2024-01-01");
      useEffect(() => {
        api = next;
      });
      return null;
    }

    await act(() => {
      root.render(
        <SWRConfig value={{ dedupingInterval: 0, provider: () => new Map() }}>
          <Probe />
        </SWRConfig>
      );
    });
    await act(async () => {
      await vi.waitFor(() => {
        if (!api?.puzzle) {
          throw new Error("puzzle still loading");
        }
      });
    });

    const started = await overlap(() => [
      api?.setWord("DON-0", "DONUT"),
      api?.setWord("DOO-0", "DOOM"),
    ]);
    expect(started).toEqual({ clears: 0, words: 1 });

    const found = Object.fromEntries(
      (api?.puzzle?.hints ?? []).map((slot) => [slot.id, slot.word])
    );
    expect(found).toEqual({ "DON-0": "DONUT", "DOO-0": "DOOM" });
    expect(words).toEqual({ "DON-0": "DONUT", "DOO-0": "DOOM" });
    root.unmount();
  });

  it("keeps a word entered after a clear once the clear has landed", async () => {
    const container = document.createElement("div");
    const root = createRoot(container);
    function Probe() {
      const next = usePuzzle("2024-01-01");
      useEffect(() => {
        api = next;
      });
      return null;
    }

    await act(() => {
      root.render(
        <SWRConfig value={{ dedupingInterval: 0, provider: () => new Map() }}>
          <Probe />
        </SWRConfig>
      );
    });
    await act(async () => {
      await vi.waitFor(() => {
        if (!api?.puzzle) {
          throw new Error("puzzle still loading");
        }
      });
    });

    const started = await overlap(() => [
      api?.clearWords(),
      api?.setWord("DON-0", "DONUT"),
    ]);
    expect(started).toEqual({ clears: 1, words: 0 });

    expect(api?.puzzle?.hints.find((slot) => slot.id === "DON-0")?.word).toBe(
      "DONUT"
    );
    expect(words).toEqual({ "DON-0": "DONUT" });
    root.unmount();
  });

  it("drops a word typed before a clear once the clear lands", async () => {
    const container = document.createElement("div");
    const root = createRoot(container);
    function Probe() {
      const next = usePuzzle("2024-01-01");
      useEffect(() => {
        api = next;
      });
      return null;
    }

    await act(() => {
      root.render(
        <SWRConfig value={{ dedupingInterval: 0, provider: () => new Map() }}>
          <Probe />
        </SWRConfig>
      );
    });
    await act(async () => {
      await vi.waitFor(() => {
        if (!api?.puzzle) {
          throw new Error("puzzle still loading");
        }
      });
    });

    const started = await overlap(() => [
      api?.setWord("DON-0", "DONUT"),
      api?.clearWords(),
    ]);
    expect(started).toEqual({ clears: 0, words: 1 });

    expect(api?.puzzle?.hints.find((slot) => slot.id === "DON-0")?.word).toBe(
      null
    );
    expect(words).toEqual({});
    root.unmount();
  });

  it("keeps a word entered after a clear that never reaches Redis", async () => {
    clearAllWordsAction.mockImplementation(async () => {
      await writeGate;
      return { applied: false };
    });
    const container = document.createElement("div");
    const root = createRoot(container);
    function Probe() {
      const next = usePuzzle("2024-01-01");
      useEffect(() => {
        api = next;
      });
      return null;
    }

    await act(() => {
      root.render(
        <SWRConfig value={{ dedupingInterval: 0, provider: () => new Map() }}>
          <Probe />
        </SWRConfig>
      );
    });
    await act(async () => {
      await vi.waitFor(() => {
        if (!api?.puzzle) {
          throw new Error("puzzle still loading");
        }
      });
    });

    const started = await overlap(() => [
      api?.clearWords(),
      api?.setWord("DON-0", "DONUT"),
    ]);
    expect(started).toEqual({ clears: 1, words: 0 });

    expect(api?.puzzle?.hints.find((slot) => slot.id === "DON-0")?.word).toBe(
      "DONUT"
    );
    expect(words).toEqual({ "DON-0": "DONUT" });
    expect(setWordAction).toHaveBeenCalledWith(
      "2024-01-01",
      "DON-0",
      "DONUT",
      0
    );
    root.unmount();
  });

  it("does not leave another date's calendar complete after a word write fails", async () => {
    let calls = 0;
    setWordAction.mockImplementation(
      async (_date: unknown, slotId: string, word: string | null) => {
        await writeGate;
        calls += 1;
        if (calls === 2) {
          return { applied: false };
        }
        if (word) {
          words[slotId] = word;
        }
        return { applied: true, puzzle: { ...puzzleWith(words), generation } };
      }
    );
    vi.stubGlobal(
      "fetch",
      vi.fn((url: string) => {
        if (String(url).includes("/dates")) {
          return Response.json({
            completedDates: [],
            dates: ["2024-01-01", "2024-01-02"],
          });
        }
        if (String(url).includes("2024-01-02")) {
          return Response.json({ puzzle: null });
        }
        return Response.json({
          puzzle: { ...puzzleWith(words), generation },
        });
      })
    );
    const container = document.createElement("div");
    const root = createRoot(container);
    const calendarApi: { current: ReturnType<typeof usePuzzle> | null } = {
      current: null,
    };
    function Probe() {
      const next = usePuzzle("2024-01-01");
      const calendar = usePuzzle("2024-01-02");
      useEffect(() => {
        api = next;
        calendarApi.current = calendar;
      });
      return null;
    }

    await act(() => {
      root.render(
        <SWRConfig value={{ dedupingInterval: 0, provider: () => new Map() }}>
          <Probe />
        </SWRConfig>
      );
    });
    await act(async () => {
      await vi.waitFor(() => {
        if (!(api?.puzzle && calendarApi.current?.datesReady)) {
          throw new Error("puzzle still loading");
        }
      });
    });

    const started = await overlap(() => [
      api?.setWord("DON-0", "DONUT"),
      api?.setWord("DOO-0", "DOOM"),
    ]);
    expect(started).toEqual({ clears: 0, words: 1 });

    expect(calendarApi.current?.completedDates).not.toContain("2024-01-01");
    root.unmount();
  });

  it.each(["cold", "warm"])(
    "refreshes the %s date index once after saving",
    async (cache) => {
      const other = "2023-12-31";
      let reads = 0;
      savePuzzleAction.mockResolvedValueOnce(BASE);
      vi.stubGlobal("fetch", (url: string) => {
        if (url !== "/api/puzzle/dates") {
          return Response.json({ puzzle: null });
        }
        reads += 1;
        if (reads === 1 && cache === "cold") {
          return new Promise<Response>(() => {
            /* Keep the initial request pending through the save. */
          });
        }
        return Response.json({
          completedDates: [other],
          dates: reads === 1 ? [other] : [BASE.date, other],
        });
      });
      const root = createRoot(document.createElement("div"));
      function Probe() {
        const next = usePuzzle(BASE.date);
        useEffect(() => {
          api = next;
        });
        return null;
      }

      try {
        await act(() => {
          root.render(
            <SWRConfig value={{ provider: () => new Map() }}>
              <Probe />
            </SWRConfig>
          );
        });
        expect(api?.datesReady).toBe(cache === "warm");
        expect(reads).toBe(1);
        await act(async () => {
          await api?.savePuzzle(BASE, BASE.hints);
        });
        expect(reads).toBe(2);
        expect(api?.dates).toEqual([BASE.date, other]);
        expect(api?.completedDates).toEqual([other]);
      } finally {
        await act(() => root.unmount());
      }
    }
  );

  it("keeps a word typed after a recreated puzzle appears and before its dates finish refreshing", async () => {
    generation = 1;
    const datesGate: {
      hold: boolean;
      release: ((response: Response) => void) | null;
    } = { hold: false, release: null };
    deletePuzzleAction.mockResolvedValue(undefined);
    savePuzzleAction.mockImplementation(() => {
      generation = 2;
      return { ...puzzleWith({}), generation };
    });
    vi.stubGlobal(
      "fetch",
      vi.fn((url: string) => {
        if (String(url).includes("/dates")) {
          if (datesGate.hold) {
            datesGate.hold = false;
            return new Promise<Response>((resolve) => {
              datesGate.release = resolve;
            });
          }
          return Response.json({
            completedDates: [],
            dates: ["2024-01-01"],
          });
        }
        return Response.json({
          puzzle: { ...puzzleWith(words), generation },
        });
      })
    );
    const container = document.createElement("div");
    const root = createRoot(container);
    function Probe() {
      const next = usePuzzle("2024-01-01");
      useEffect(() => {
        api = next;
      });
      return null;
    }

    await act(() => {
      root.render(
        <SWRConfig value={{ dedupingInterval: 0, provider: () => new Map() }}>
          <Probe />
        </SWRConfig>
      );
    });
    await act(async () => {
      await vi.waitFor(() => {
        if (api?.puzzle?.generation !== 1) {
          throw new Error("puzzle still loading");
        }
      });
    });
    await act(async () => {
      await api?.deletePuzzle();
    });

    datesGate.hold = true;
    const saved = api?.savePuzzle(
      {
        centerLetter: BASE.centerLetter,
        grid: BASE.grid,
        lengths: BASE.lengths,
        letterSet: BASE.letterSet,
        pangramCount: BASE.pangramCount,
        startLetters: BASE.startLetters,
      },
      BASE.hints
    );
    await act(async () => {
      await vi.waitFor(() => {
        if (!(api?.puzzle?.generation === 2 && datesGate.release)) {
          throw new Error("recreated puzzle is not visible yet");
        }
      });
    });

    const typed = api?.setWord("DON-0", "DONUT");
    datesGate.release?.(
      Response.json({ completedDates: [], dates: ["2024-01-01"] })
    );
    await act(async () => {
      await saved;
      await typed;
    });

    expect(setWordAction).toHaveBeenCalledWith(
      "2024-01-01",
      "DON-0",
      "DONUT",
      2
    );
    expect(api?.puzzle?.hints.find((slot) => slot.id === "DON-0")?.word).toBe(
      "DONUT"
    );
    root.unmount();
  });
});

const DATES_INDEX = "/api/puzzle/dates";

/** Mounts `usePuzzle(date)` against a stubbed API holding one saved date. */
async function mountPuzzle(date: string, saved: boolean) {
  const request = vi.fn(async (url: string) =>
    Response.json(
      url === DATES_INDEX
        ? { completedDates: [], dates: [BASE.date] }
        : { puzzle: saved ? { ...BASE, date } : null }
    )
  );
  vi.stubGlobal("fetch", request);
  const root = createRoot(document.createElement("div"));
  let api!: ReturnType<typeof usePuzzle>;
  function Probe() {
    api = usePuzzle(date);
    return null;
  }
  await act(() => {
    root.render(
      <SWRConfig value={{ provider: () => new Map() }}>
        <Probe />
      </SWRConfig>
    );
  });
  return {
    api: () => api,
    indexReads: () =>
      request.mock.calls.filter(([url]) => url === DATES_INDEX).length,
    request,
    unmount: async () => {
      await act(() => root.unmount());
      vi.unstubAllGlobals();
    },
  };
}

test.each([
  { date: "sample", expected: 0, saved: true },
  { date: "sample", expected: 1, saved: false },
  { date: BASE.date, expected: 1, saved: true },
])(
  "loads the date index for $date when needed (saved=$saved)",
  async ({ date, saved, expected }) => {
    const mounted = await mountPuzzle(date, saved);
    try {
      const api = mounted.api();
      expect(mounted.request).toHaveBeenCalledTimes(1 + expected);
      expect(mounted.request).toHaveBeenCalledWith(`/api/puzzle?date=${date}`);
      expect(api.puzzle?.date ?? null).toBe(saved ? date : null);
      expect(mounted.indexReads()).toBe(expected);
      expect(api.datesReady).toBe(expected === 1);
    } finally {
      await mounted.unmount();
    }
  }
);

test("loads the date index once the saved sample is deleted", async () => {
  const mounted = await mountPuzzle("sample", true);
  try {
    expect(mounted.indexReads()).toBe(0);
    await act(async () => {
      await mounted.api().deletePuzzle();
    });
    expect(mounted.api().puzzle).toBeNull();
    expect(mounted.api().dates).toEqual([BASE.date]);
    expect(mounted.indexReads()).toBe(1);
  } finally {
    await mounted.unmount();
  }
});
