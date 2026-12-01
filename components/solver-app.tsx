"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { HintsList } from "@/components/hints-list";
import { MatrixGrid } from "@/components/matrix-grid";
import { ProgressSummary } from "@/components/progress-summary";
import { SetupPanel } from "@/components/setup-panel";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { DatePicker } from "@/components/ui/date-picker";
import { usePuzzle } from "@/hooks/use-puzzle";
import { derive } from "@/lib/derive";
import { parseLocalDate, SAMPLE_ID, toLocalISO } from "@/lib/keys";
import { allowedLetters } from "@/lib/letters";
import { FIRST_PUZZLE_ISO, latestPuzzleDateISO } from "@/lib/puzzle-date";
import { routeEntryDecision, solverPhase } from "@/lib/solver-phase";
import type { HintSlot, MatrixData } from "@/lib/types";

interface SolverAppProps {
  date: string;
}

const routeForDate = (date: string): string =>
  date === SAMPLE_ID ? "/sample" : `/${date}`;

const puzzleLabel = (date: string): string =>
  date === SAMPLE_ID
    ? "the sample puzzle"
    : `the ${parseLocalDate(date).toLocaleDateString("en-US", {
        day: "numeric",
        month: "long",
        year: "numeric",
      })} puzzle`;

export function SolverApp({ date }: SolverAppProps) {
  const router = useRouter();
  const {
    isSample,
    puzzle,
    isLoading,
    saving,
    savePuzzle,
    setWord,
    deletePuzzle,
    dates,
    completedDates,
    datesReady,
    datesError,
    puzzleError,
    reloadDates,
    reloadPuzzle,
    clearWords,
  } = usePuzzle(date);
  const retryLoad = useCallback(() => {
    reloadPuzzle().catch(() => {
      // A failed retry leaves the hook in its error phase.
    });
  }, [reloadPuzzle]);
  const [autoFetchDate, setAutoFetchDate] = useState<string | null>(null);
  const [showDeleteDialog, setShowDeleteDialog] = useState(false);
  const routeEntry = useRef({ date, evaluated: false });

  // Evaluate each route entry once after its puzzle and date index have loaded.
  // Later mutations on the same route (notably deletion) must not scrape again.
  useEffect(() => {
    if (routeEntry.current.date !== date) {
      routeEntry.current = { date, evaluated: false };
    }
    const decision = routeEntryDecision({
      datesReady,
      evaluated: routeEntry.current.evaluated,
      hasPuzzle: Boolean(puzzle),
      isLoading,
      isSample,
      puzzleError,
    });
    if (decision === "wait") {
      return;
    }
    routeEntry.current.evaluated = true;
    if (decision === "fetch") {
      setAutoFetchDate(date);
    }
  }, [date, datesReady, isLoading, isSample, puzzle, puzzleError]);

  const derived = useMemo(() => (puzzle ? derive(puzzle) : null), [puzzle]);

  const letters = useMemo(
    () => (puzzle ? allowedLetters(puzzle) : []),
    [puzzle]
  );

  // For each first letter, the word lengths that still have at least one unfound
  // answer. Used by the hint list to show, per prefix group, which lengths the
  // remaining slots could be. Coarse by design (the matrix is letter × length,
  // not prefix × length) — see GLOSSARY.md → Matrix.
  const availableLengthsByLetter = useMemo(() => {
    if (!(puzzle && derived)) {
      return {} as Record<string, number[]>;
    }
    const out: Record<string, number[]> = {};
    for (const letter of puzzle.startLetters) {
      const lengths: number[] = [];
      for (const len of puzzle.lengths) {
        const total = puzzle.grid[letter]?.[len] ?? 0;
        const found = derived.found[letter]?.[len] ?? 0;
        if (total - found > 0) {
          lengths.push(len);
        }
      }
      out[letter] = lengths;
    }
    return out;
  }, [puzzle, derived]);

  const handleDateChange = useCallback(
    (next: string) => {
      router.push(routeForDate(next));
    },
    [router]
  );

  const handleDatePickerChange = useCallback(
    (selectedDate: Date) => handleDateChange(toLocalISO(selectedDate)),
    [handleDateChange]
  );

  const handleRetryDates = useCallback(() => {
    reloadDates();
  }, [reloadDates]);

  const handleAutoFetchHandled = useCallback(() => {
    setAutoFetchDate(null);
  }, []);

  // Convert date strings to Date objects for the date picker
  const disabledDates = useMemo(
    () => dates.map((d) => parseLocalDate(d)),
    [dates]
  );

  const handleRequestDelete = useCallback(() => {
    setShowDeleteDialog(true);
  }, []);

  const handleConfirmDelete = useCallback(() => {
    setShowDeleteDialog(false);
    deletePuzzle();
  }, [deletePuzzle]);

  const handleLoad = useCallback(
    async (matrix: MatrixData, hints: HintSlot[], id: string) => {
      const savedId = await savePuzzle(matrix, hints, id);
      if (savedId !== date) {
        router.push(routeForDate(savedId));
      }
    },
    [date, router, savePuzzle]
  );

  const phase = solverPhase({
    hasPuzzle: Boolean(puzzle && derived),
    isLoading,
    puzzleError,
  });

  // The header date control: a sample badge, an error/retry when the date index
  // failed to load, or the picker (disabled until the index is ready).
  const renderHeaderDateControl = () => {
    if (isSample) {
      return (
        <span className="rounded-full border border-primary/40 bg-primary/10 px-3 py-1 font-medium text-foreground/80 text-xs">
          Sample data
        </span>
      );
    }
    if (datesError) {
      return (
        <Button onClick={handleRetryDates} size="sm" variant="outline">
          Couldn&apos;t load dates — retry
        </Button>
      );
    }
    return (
      <DatePicker
        completedDates={completedDates}
        disabled={!datesReady}
        disabledDates={disabledDates}
        enabledDateIndicator
        maxDate={parseLocalDate(latestPuzzleDateISO())}
        minDate={parseLocalDate(FIRST_PUZZLE_ISO)}
        onDateChange={handleDatePickerChange}
        value={parseLocalDate(date)}
      />
    );
  };

  const renderBody = () => {
    if (phase === "loading") {
      return (
        <div className="py-20 text-center text-muted-foreground text-sm">
          Loading puzzle…
        </div>
      );
    }

    if (phase === "error") {
      return (
        <div className="space-y-3 py-20 text-center">
          <p className="text-muted-foreground text-sm">
            Couldn&apos;t load this puzzle.
          </p>
          <Button onClick={retryLoad} size="sm" variant="outline">
            Retry
          </Button>
        </div>
      );
    }

    if (phase === "setup") {
      return (
        <div className="space-y-4">
          <SetupPanel
            autoFetchDate={autoFetchDate}
            completedDates={completedDates}
            date={date}
            dates={dates}
            datesError={datesError}
            datesReady={datesReady}
            onAutoFetchHandled={handleAutoFetchHandled}
            onLoad={handleLoad}
            onRetryDates={handleRetryDates}
            onSelectExisting={handleDateChange}
            saving={saving}
          />
        </div>
      );
    }

    if (phase === "solving" && puzzle && derived) {
      return (
        <div className="grid grid-cols-1 gap-4">
          <div className="space-y-4">
            <ProgressSummary derived={derived} />
            <MatrixGrid derived={derived} puzzle={puzzle} />
          </div>
          <div className="space-y-4">
            <HintsList
              allowedLetters={letters}
              availableLengthsByLetter={availableLengthsByLetter}
              centerLetter={puzzle.centerLetter}
              hints={puzzle.hints}
              letterSet={puzzle.letterSet}
              onClearWords={clearWords}
              onSetWord={setWord}
            />
            <Button
              className="text-muted-foreground"
              onClick={handleRequestDelete}
              size="sm"
              variant="ghost"
            >
              Delete this puzzle
            </Button>
            <AlertDialog
              onOpenChange={setShowDeleteDialog}
              open={showDeleteDialog}
            >
              <AlertDialogContent>
                <AlertDialogHeader>
                  <AlertDialogTitle>Delete this puzzle?</AlertDialogTitle>
                  <AlertDialogDescription>
                    This will remove {puzzleLabel(date)} and all its entered
                    words. This action cannot be undone.
                  </AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                  <AlertDialogCancel>Cancel</AlertDialogCancel>
                  <AlertDialogAction
                    className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
                    onClick={handleConfirmDelete}
                  >
                    Delete puzzle
                  </AlertDialogAction>
                </AlertDialogFooter>
              </AlertDialogContent>
            </AlertDialog>
          </div>
        </div>
      );
    }

    return null;
  };

  return (
    <main className="mx-auto min-h-svh w-full max-w-208 px-4 pt-8 pb-24 sm:px-6 sm:pt-12">
      <header className="mb-8 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-primary font-bold text-lg text-primary-foreground">
            B
          </div>
          <div>
            <h1 className="font-semibold text-2xl text-foreground tracking-tight">
              Spelling Bee Solver
            </h1>
          </div>
        </div>

        <div className="flex items-center gap-3">
          {renderHeaderDateControl()}
          {saving ? (
            <span className="text-muted-foreground text-xs">Saving…</span>
          ) : null}
        </div>
      </header>

      {renderBody()}
    </main>
  );
}
