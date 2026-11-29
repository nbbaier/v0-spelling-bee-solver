"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import useSWR, { useSWRConfig } from "swr";
import {
  clearAllWordsAction,
  clearWordsForSlotsAction,
  deletePuzzleAction,
  savePuzzleAction,
  setWordAction,
} from "@/app/actions";
import { isPuzzleComplete } from "@/lib/derive";
import { isSampleId } from "@/lib/keys";
import {
  type PuzzleResponse,
  withoutWords,
  withSlotWord,
} from "@/lib/puzzle-view";
import type { HintSlot, MatrixData, PuzzleDates } from "@/lib/types";

const fetcher = async <T>(url: string): Promise<T> => {
  const res = await fetch(url);
  if (!res.ok) {
    throw new Error("Failed to load puzzle");
  }
  return res.json();
};

const DATES_KEY = "/api/puzzle/dates";
const keyForDate = (d: string) => `/api/puzzle?date=${d}`;

export function usePuzzle(date: string) {
  const [saving, setSaving] = useState(false);
  const { mutate: globalMutate } = useSWRConfig();
  const view = useRef<PuzzleResponse | undefined>(undefined);
  const writes = useRef(0);
  const stale = useRef(false);
  const tail = useRef<Promise<unknown>>(Promise.resolve());
  const savingCount = useRef(0);

  const key = keyForDate(date);
  const {
    data,
    error: puzzleErrorRaw,
    isLoading,
    mutate,
  } = useSWR<PuzzleResponse>(key, fetcher, {
    revalidateOnFocus: false,
  });
  // The date index is one shared cache entry, so the saved-vs-unsaved answer is
  // the same no matter which date is currently active.
  const {
    data: datesData,
    error: datesErrorRaw,
    mutate: reloadDates,
  } = useSWR<PuzzleDates>(DATES_KEY, fetcher, {
    revalidateOnFocus: false,
  });

  const puzzle = data?.puzzle ?? null;
  const puzzleError = data === undefined && puzzleErrorRaw !== undefined;
  useEffect(() => {
    if (writes.current === 0) {
      view.current = data;
    }
  }, [data]);
  const dates = datesData?.dates ?? [];
  // Whether the authoritative index has loaded. Until it has (or if it failed),
  // an empty `dates` is not proof that nothing is saved, so callers must not make
  // saved-vs-unsaved routing decisions yet.
  const datesReady = datesData !== undefined;
  // Surface a load failure (only meaningful before any list has been cached) so
  // the UI can offer a retry instead of leaving the pickers silently disabled.
  const datesError = !datesReady && datesErrorRaw !== undefined;
  // Overlay optimistic progress for the active puzzle, including rollbacks.
  const completedDateSet = new Set(datesData?.completedDates ?? []);
  if (puzzle && !isSampleId(date) && dates.includes(date)) {
    if (isPuzzleComplete(puzzle)) {
      completedDateSet.add(date);
    } else {
      completedDateSet.delete(date);
    }
  }
  const completedDates = Array.from(completedDateSet);

  // Apply an update to the single date-index cache entry.
  const updateDates = useCallback(
    (update: (current: PuzzleDates) => PuzzleDates) => {
      if (!datesData) {
        // No authoritative list cached yet — revalidate to pull the server's
        // list (which already reflects the save/delete we just persisted) rather
        // than optimistically mutating from an empty array and clobbering it.
        return globalMutate<PuzzleDates>(DATES_KEY);
      }
      return globalMutate<PuzzleDates>(
        DATES_KEY,
        (current) => (current ? update(current) : current),
        { revalidate: false }
      );
    },
    [globalMutate, datesData]
  );

  // Keep completion for other dates available after navigating away. Use the
  // mutation's resolved puzzle so failed writes never commit an index change.
  const updateCompletion = useCallback(
    (response: PuzzleResponse | undefined) => {
      const saved = response?.puzzle;
      if (!saved || isSampleId(saved.date)) {
        return;
      }
      return updateDates((current) => ({
        ...current,
        completedDates: [
          ...current.completedDates.filter((d) => d !== saved.date),
          ...(isPuzzleComplete(saved) ? [saved.date] : []),
        ],
      }));
    },
    [updateDates]
  );

  const enqueue = useCallback(<T>(task: () => Promise<T>): Promise<T> => {
    const run = tail.current.then(task, task);
    tail.current = run.then(
      () => undefined,
      () => undefined
    );
    return run;
  }, []);

  const beginSaving = useCallback(() => {
    savingCount.current += 1;
    setSaving(true);
  }, []);

  const endSaving = useCallback(() => {
    savingCount.current -= 1;
    if (savingCount.current === 0) {
      setSaving(false);
    }
  }, []);

  const settle = useCallback(async () => {
    writes.current -= 1;
    if (writes.current === 0 && stale.current) {
      stale.current = false;
      const fresh = await mutate();
      view.current = fresh;
    }
  }, [mutate]);

  // Create/replace the puzzle for the current date (or an explicit id, e.g. "sample").
  // The cache is the puzzle read back after the write, including any words the
  // save kept, rather than the blank hint list the form submitted.
  const savePuzzle = useCallback(
    async (
      matrix: MatrixData,
      hints: HintSlot[],
      targetId?: string
    ): Promise<string> => {
      const id = targetId ?? date;
      return await enqueue(async () => {
        beginSaving();
        writes.current += 1;
        try {
          const saved = await savePuzzleAction(id, matrix, hints);
          const response: PuzzleResponse = { puzzle: saved };
          view.current = response;
          if (id === date) {
            await mutate(response, { revalidate: false });
          } else {
            // Cross-date save writes the target key directly. The bound mutate
            // is tied to the current key, and navigating first would race an
            // empty fetch for the target key.
            await globalMutate(keyForDate(id), response, { revalidate: false });
          }
          if (!isSampleId(id)) {
            await updateDates((current) => ({
              ...current,
              dates: Array.from(new Set([id, ...current.dates]))
                .sort()
                .reverse(),
            }));
            await reloadDates();
          }
          return id;
        } finally {
          writes.current -= 1;
          endSaving();
        }
      });
    },
    [
      beginSaving,
      date,
      endSaving,
      enqueue,
      globalMutate,
      mutate,
      reloadDates,
      updateDates,
    ]
  );

  // Record or clear a found word. The visible puzzle is patched immediately
  // from the latest local snapshot, and the server write is queued so a slow
  // reply cannot replace a newer slot.
  const setWord = useCallback(
    async (slotId: string, word: string | null) => {
      const cleaned =
        word && word.trim().length > 0 ? word.trim().toUpperCase() : null;
      const generation = (view.current ?? data)?.puzzle?.generation ?? 0;
      const next = withSlotWord(view.current ?? data, slotId, cleaned);
      view.current = next;
      writes.current += 1;
      const persisted = enqueue(async () => {
        try {
          const result = await setWordAction(date, slotId, cleaned, generation);
          if (!result.applied) {
            stale.current = true;
            return;
          }
          if (writes.current === 1 && result.puzzle) {
            view.current = { puzzle: result.puzzle };
            await mutate(view.current, { revalidate: false });
          }
          await updateCompletion(view.current);
        } catch (error) {
          stale.current = true;
          throw error;
        }
      });
      try {
        await mutate(next, { revalidate: false });
        await persisted;
      } finally {
        await settle();
      }
    },
    [data, date, enqueue, mutate, settle, updateCompletion]
  );

  // Remove the current puzzle and return to the loader.
  const deletePuzzle = useCallback(async () => {
    const next: PuzzleResponse = { puzzle: null };
    view.current = next;
    writes.current += 1;
    beginSaving();
    const persisted = enqueue(async () => {
      try {
        await deletePuzzleAction(date);
        if (!isSampleId(date)) {
          await updateDates((current) => ({
            completedDates: current.completedDates.filter((d) => d !== date),
            dates: current.dates.filter((d) => d !== date),
          }));
        }
      } catch (error) {
        stale.current = true;
        throw error;
      }
    });
    try {
      await mutate(next, { revalidate: false });
      await persisted;
    } finally {
      endSaving();
      await settle();
    }
  }, [beginSaving, date, endSaving, enqueue, mutate, settle, updateDates]);

  // Clear entered words for the current puzzle. Pass a list of slot IDs to clear
  // only those slots; omit it to clear every word.
  const clearWords = useCallback(
    async (slotIds?: string[]) => {
      const generation = (view.current ?? data)?.puzzle?.generation ?? 0;
      const next = withoutWords(view.current ?? data, slotIds ?? null);
      view.current = next;
      writes.current += 1;
      const persisted = enqueue(async () => {
        try {
          const result = slotIds
            ? await clearWordsForSlotsAction(date, slotIds, generation)
            : await clearAllWordsAction(date, generation);
          if (!result.applied) {
            stale.current = true;
            return;
          }
          if (writes.current === 1 && result.puzzle) {
            view.current = { puzzle: result.puzzle };
            await mutate(view.current, { revalidate: false });
          }
          await updateCompletion(view.current);
        } catch (error) {
          stale.current = true;
          throw error;
        }
      });
      try {
        await mutate(next, { revalidate: false });
        await persisted;
      } finally {
        await settle();
      }
    },
    [data, date, enqueue, mutate, settle, updateCompletion]
  );

  const isSample = isSampleId(date);
  return {
    clearWords,
    completedDates,
    date,
    dates,
    datesError,
    datesReady,
    deletePuzzle,
    isLoading,
    isSample,
    puzzle,
    puzzleError,
    reloadDates,
    reloadPuzzle: mutate,
    savePuzzle,
    saving,
    setWord,
  };
}
