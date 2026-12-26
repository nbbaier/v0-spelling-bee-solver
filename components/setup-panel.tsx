"use client";

import { cn } from "cn";
import type { ChangeEvent, KeyboardEvent, MouseEvent } from "react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { FetchPuzzleResult } from "@/app/actions";
import {
  fetchPuzzleByDateAction,
  fetchPuzzleFromUrlAction,
} from "@/app/actions";
import { Button } from "@/components/ui/button";
import { DatePicker } from "@/components/ui/date-picker";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { parseLocalDate, SAMPLE_ID } from "@/lib/keys";
import { isCompleteLetterSet, normalizeLetterSet } from "@/lib/letters";
import { parseHints, parseMatrix } from "@/lib/parse";
import { FIRST_PUZZLE_ISO, latestPuzzleDateISO } from "@/lib/puzzle-date";
import {
  SAMPLE_CENTER_LETTER,
  SAMPLE_HINTS,
  SAMPLE_LETTER_SET,
  SAMPLE_MATRIX,
  SAMPLE_PANGRAM_COUNT,
} from "@/lib/sample";
import {
  centerLetterChoices,
  dateSelectAction,
  seedLetterSet,
  visibleCenterLetter,
} from "@/lib/setup-state";
import type { HintSlot, MatrixData } from "@/lib/types";

const MATRIX_PLACEHOLDER =
  "\t4\t5\t6\t7\nD\t2\t3\t1\t1\nO\t1\t2\t\t\nN\t\t1\t1\t";
const HINTS_PLACEHOLDER = "DON x1  DOO x1  DRO x4  NOD x2";

type Mode = "date" | "sample";

interface Props {
  // A date the parent wants scraped automatically (the user picked a date with
  // no saved puzzle). Consumed once via onAutoFetchHandled.
  autoFetchDate: string | null;
  completedDates: string[];
  date: string;
  // Dates that already have a saved puzzle — shown as indicators in the picker
  // and used to load existing puzzles directly instead of re-scraping.
  dates: string[];
  // The date index failed to load; the picker stays disabled but offers a retry.
  datesError: boolean;
  // Whether the date index has loaded; routing can't be decided until it has.
  datesReady: boolean;
  onAutoFetchHandled: () => void;
  onLoad: (matrix: MatrixData, hints: HintSlot[], id: string) => void;
  onRetryDates: () => void;
  // Switch the app to an already-saved puzzle for this date (no scrape).
  onSelectExisting: (date: string) => void;
  saving?: boolean;
}

function loadButtonLabel(saving: boolean, mode: Mode): string {
  if (saving) {
    return "Saving…";
  }
  return mode === "sample" ? "Load sample data" : "Load puzzle";
}

function CenterLetterPicker({
  letters,
  value,
  onChange,
}: {
  letters: string[];
  value: string | null;
  onChange: (next: string | null) => void;
}) {
  const handleLetterClick = useCallback(
    (event: MouseEvent<HTMLButtonElement>) => {
      const {
        currentTarget: {
          dataset: { letter },
        },
      } = event;
      onChange(value === letter ? null : (letter ?? null));
    },
    [onChange, value]
  );

  return (
    <fieldset className="min-w-0 space-y-2">
      <legend className="text-sm leading-none font-medium">
        Center letter
      </legend>
      <div className="flex flex-wrap items-center gap-1.5">
        {letters.map((l) => {
          const selected = value === l;
          return (
            <button
              aria-pressed={selected}
              className={cn(
                "rounded-full px-2.5 py-0.5 font-mono text-xs font-medium transition-colors",
                selected
                  ? "bg-primary text-primary-foreground"
                  : "bg-muted text-muted-foreground hover:bg-muted/60"
              )}
              data-letter={l}
              key={l}
              onClick={handleLetterClick}
              type="button"
            >
              {l}
            </button>
          );
        })}
      </div>
      <p className="text-muted-foreground text-xs">
        The required letter for every answer. Fetched from the NYT
        automatically; pick it manually if you pasted the grid by hand.
      </p>
    </fieldset>
  );
}

// The puzzle's full 7-letter set. A fetch supplies all seven; a hand-pasted
// grid only reveals the letters that begin an answer, so the user must confirm
// the rest (letters used only mid-word are otherwise lost — the #19 regression).
function LetterSetInput({
  value,
  onChange,
  complete,
}: {
  value: string;
  onChange: (next: string) => void;
  complete: boolean;
}) {
  const handleChange = useCallback(
    (event: ChangeEvent<HTMLInputElement>) => onChange(event.target.value),
    [onChange]
  );

  return (
    <div className="space-y-2">
      <Label htmlFor="letter-set">Letter set</Label>
      <Input
        autoCapitalize="characters"
        className="font-mono text-base uppercase md:text-sm"
        id="letter-set"
        onChange={handleChange}
        placeholder="RDGINOW"
        value={value}
      />
      {complete ? (
        <p className="text-muted-foreground text-xs">
          All seven puzzle letters. Fetched automatically.
        </p>
      ) : (
        <p className="text-foreground rounded-md bg-amber-500/10 px-3 py-2 text-xs">
          Confirm all 7 puzzle letters. A pasted grid only lists letters that
          begin an answer, so add any that appear only in the middle of a word.
        </p>
      )}
    </div>
  );
}

// Inline status under the date picker: a fetch error, a "saved under another
// date" note, or a partial-3-letter-hints warning.
function FetchStatusMessages({
  fetchError,
  fetchedDate,
  date,
  failedPrefixes,
}: {
  fetchError: string | null;
  fetchedDate: string | null;
  date: string;
  failedPrefixes: string[];
}) {
  return (
    <>
      {fetchError ? (
        <p
          className="bg-destructive/10 text-destructive rounded-md px-3 py-2 text-sm"
          role="alert"
        >
          {fetchError}
        </p>
      ) : null}
      {fetchedDate && fetchedDate !== date ? (
        <p className="bg-primary/10 text-foreground rounded-md px-3 py-2 text-xs">
          Fetched the puzzle for{" "}
          <span className="font-semibold">{fetchedDate}</span> — it will be
          saved under that date.
        </p>
      ) : null}
      {failedPrefixes.length > 0 ? (
        <p className="text-foreground rounded-md bg-amber-500/10 px-3 py-2 text-xs">
          Couldn&apos;t fetch the 3-letter hints for{" "}
          <span className="font-mono font-semibold">
            {failedPrefixes.join(", ")}
          </span>
          . Add those by hand in the hint list below.
        </p>
      ) : null}
    </>
  );
}

export function SetupPanel({
  completedDates,
  date,
  dates,
  datesReady,
  datesError,
  onRetryDates,
  autoFetchDate,
  onAutoFetchHandled,
  onSelectExisting,
  onLoad,
  saving,
}: Props) {
  const [mode, setMode] = useState<Mode>("date");
  const [matrixText, setMatrixText] = useState("");
  const [hintsText, setHintsText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [centerLetter, setCenterLetter] = useState<string | null>(null);
  // The puzzle's 7-letter set. Filled from a scrape, or seeded from the pasted
  // grid's start letters for the user to complete (see the effect below).
  const [letterSet, setLetterSet] = useState("");
  // The puzzle's pangram count. Only a scrape supplies it; a hand-pasted
  // puzzle's count stays null (unknown).
  const [pangramCount, setPangramCount] = useState<number | null>(null);

  // URL-fetch state.
  const [url, setUrl] = useState("");
  const [fetching, setFetching] = useState(false);
  const [fetchError, setFetchError] = useState<string | null>(null);
  // The resolved save target (picked date, or the URL page's own date). Held
  // locally rather than pushed to the parent SWR key, so a fetch never remounts
  // this panel and discards the fields; it's committed to the parent at Load.
  const [fetchedDate, setFetchedDate] = useState<string | null>(null);
  const [failedPrefixes, setFailedPrefixes] = useState<string[]>([]);
  // The hand-entry fields stay hidden until a lookup finishes: a success fills
  // them for review, a failure leaves them empty to paste into. The user can
  // also open them directly.
  const [showFields, setShowFields] = useState(false);

  // Live-parse the matrix so the center-letter pills reflect the letters the
  // user has actually entered. A failed parse (e.g. mid-typing) just yields an
  // empty list — the load-time parse will surface the real error.
  const parsedLetters = useMemo(() => {
    if (matrixText.trim().length === 0) {
      return [];
    }
    try {
      return parseMatrix(matrixText).startLetters;
    } catch {
      return [];
    }
  }, [matrixText]);

  // Canonical form of the entered set, and whether it's authoritative: all seven
  // letters AND every grid start letter (so allowedLetters' union stays a no-op;
  // see lib/letters.ts → isCompleteLetterSet).
  const normalizedLetterSet = useMemo(
    () => normalizeLetterSet(letterSet),
    [letterSet]
  );
  const letterSetComplete = isCompleteLetterSet(letterSet, parsedLetters);
  // The center letter must be one of the puzzle's letters, so offer the full
  // set when known; fall back to the grid's start letters until it is.
  const centerLetterOptions = useMemo(
    () =>
      centerLetterChoices(
        normalizedLetterSet,
        parsedLetters,
        letterSetComplete
      ),
    [letterSetComplete, normalizedLetterSet, parsedLetters]
  );

  // Seed the letter-set field once per distinct pasted grid. Clearing the field
  // afterwards stays cleared; a scraped set and later edits are not overwritten.
  const seededKey = useRef("");
  useEffect(() => {
    const parsedKey = parsedLetters.join("");
    const next = seedLetterSet(letterSet, parsedKey, seededKey.current);
    seededKey.current = next.seededKey;
    if (next.letterSet !== letterSet) {
      setLetterSet(next.letterSet);
    }
  }, [letterSet, parsedLetters]);
  const shownCenter = visibleCenterLetter(centerLetter, centerLetterOptions);

  // Dates with a saved puzzle, as Date objects for the picker's indicators.
  const datesWithData = useMemo(() => dates.map(parseLocalDate), [dates]);

  // Monotonic token so a slow earlier request can't overwrite the fields after a
  // newer one has already landed (e.g. the user picks several dates quickly).
  const requestToken = useRef(0);

  // Fill the editable fields from a successful scrape (shared by the date and
  // URL paths). `targetDate` becomes the save target: the picked date for the
  // date path, or the page's own date (which may be null) for the URL path.
  const applyResult = useCallback(
    (
      result: Extract<
        Awaited<ReturnType<typeof fetchPuzzleByDateAction>>,
        { ok: true }
      >,
      targetDate: string | null
    ) => {
      setMatrixText(result.matrixText);
      setHintsText(result.hintsText);
      setFetchedDate(targetDate);
      setFailedPrefixes(result.failedPrefixes);
      setCenterLetter(result.centerLetter);
      setLetterSet(result.letterSet);
      setPangramCount(result.pangramCount);
    },
    []
  );

  // Clears a previous result after a failed lookup, so the empty fields are
  // pasted into and saved under `failedTarget` (the picked date, or null to
  // fall back to the page date) rather than the earlier fetch's date.
  const resetResult = useCallback((failedTarget: string | null) => {
    setMatrixText("");
    setHintsText("");
    setFetchedDate(failedTarget);
    setFailedPrefixes([]);
    setCenterLetter(null);
    setLetterSet("");
    setPangramCount(null);
  }, []);

  // Runs a scrape and applies it only if no newer request has started. Keeps the
  // resolved date local (via applyResult → fetchedDate) rather than touching the
  // parent SWR key, so this panel isn't remounted mid-fetch.
  const runFetch = useCallback(
    async (
      fetcher: () => Promise<FetchPuzzleResult>,
      targetDate: (result: FetchPuzzleResult & { ok: true }) => string | null,
      failedTarget: string | null,
      reachError: string
    ) => {
      requestToken.current += 1;
      const token = requestToken.current;
      setFetchError(null);
      setError(null);
      setFetching(true);
      try {
        const result = await fetcher();
        if (token !== requestToken.current) {
          return; // a newer request superseded this one
        }
        if (result.ok) {
          applyResult(result, targetDate(result));
        } else {
          resetResult(failedTarget);
          setFetchError(result.error);
        }
        setShowFields(true);
      } catch {
        if (token === requestToken.current) {
          resetResult(failedTarget);
          setFetchError(reachError);
          setShowFields(true);
        }
      } finally {
        if (token === requestToken.current) {
          setFetching(false);
        }
      }
    },
    [applyResult, resetResult]
  );

  // Picking a date is the primary way to load a puzzle. If that date already has
  // a saved puzzle, switch to it directly; otherwise load it from the NYT
  // server-side, with the picked date as the save target.
  const handleDateSelect = useCallback(
    (next: string, recoverMissing = false) => {
      if (dateSelectAction(next, dates, recoverMissing) === "navigate") {
        onSelectExisting(next);
        return;
      }
      runFetch(
        () => fetchPuzzleByDateAction(next),
        () => next,
        next,
        "Couldn't reach the NYT. Try again."
      );
    },
    [dates, onSelectExisting, runFetch]
  );

  const handleFetch = useCallback(() => {
    runFetch(
      () => fetchPuzzleFromUrlAction(url),
      (result) => result.date,
      null,
      "Couldn't reach the puzzle. Check the URL and try again."
    );
  }, [runFetch, url]);

  // When the parent drops us into the loader for a date with no saved puzzle,
  // scrape it automatically. A handled-date ref makes consumption idempotent so
  // Strict Mode's double-invoked effect can't start two scrapes for one
  // selection; clearing the signal lets a later re-selection re-fire.
  const handledAutoFetch = useRef<string | null>(null);
  useEffect(() => {
    if (!autoFetchDate) {
      handledAutoFetch.current = null;
      return;
    }
    if (handledAutoFetch.current === autoFetchDate) {
      return;
    }
    handledAutoFetch.current = autoFetchDate;
    handleDateSelect(autoFetchDate, true);
    onAutoFetchHandled();
  }, [autoFetchDate, handleDateSelect, onAutoFetchHandled]);

  const handleLoad = useCallback(() => {
    setError(null);
    if (mode === "sample") {
      try {
        const { startLetters, lengths, grid } = parseMatrix(SAMPLE_MATRIX);
        const hints = parseHints(SAMPLE_HINTS);
        onLoad(
          {
            centerLetter: SAMPLE_CENTER_LETTER,
            grid,
            lengths,
            letterSet: SAMPLE_LETTER_SET,
            pangramCount: SAMPLE_PANGRAM_COUNT,
            startLetters,
          },
          hints,
          SAMPLE_ID
        );
      } catch (e) {
        setError(
          e instanceof Error ? e.message : "Could not parse the sample."
        );
      }
      return;
    }
    try {
      const { startLetters, lengths, grid } = parseMatrix(matrixText);
      const hints = parseHints(hintsText);
      onLoad(
        {
          centerLetter: shownCenter,
          grid,
          lengths,
          // Persist the set only when it holds all seven letters. An incomplete
          // hand-confirmed set is stored as "" (unknown) so nothing downstream
          // trusts it as authoritative; validation then falls back to the grid's
          // start letters. See lib/letters.ts → allowedLetters.
          letterSet: letterSetComplete ? normalizedLetterSet : "",
          pangramCount,
          startLetters,
        },
        hints,
        fetchedDate ?? date
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not parse the puzzle.");
    }
  }, [
    date,
    fetchedDate,
    hintsText,
    letterSetComplete,
    matrixText,
    mode,
    normalizedLetterSet,
    onLoad,
    pangramCount,
    shownCenter,
  ]);

  const handleShowFields = useCallback(() => {
    setShowFields(true);
  }, []);

  const handleDateMode = useCallback(() => {
    setMode("date");
    setError(null);
  }, []);

  const handleSampleMode = useCallback(() => {
    setMode("sample");
    setError(null);
  }, []);

  const handleDatePickerChange = useCallback(
    (selectedDate: Date) => {
      const y = selectedDate.getFullYear();
      const m = String(selectedDate.getMonth() + 1).padStart(2, "0");
      const day = String(selectedDate.getDate()).padStart(2, "0");
      handleDateSelect(`${y}-${m}-${day}`);
    },
    [handleDateSelect]
  );

  const handleUrlChange = useCallback(
    (event: ChangeEvent<HTMLInputElement>) => {
      setUrl(event.target.value);
      if (fetchError) {
        setFetchError(null);
      }
    },
    [fetchError]
  );

  const handleUrlKeyDown = useCallback(
    (event: KeyboardEvent<HTMLInputElement>) => {
      if (event.key === "Enter" && url.trim() && !fetching) {
        event.preventDefault();
        handleFetch();
      }
    },
    [fetching, handleFetch, url]
  );

  const handleMatrixChange = useCallback(
    (event: ChangeEvent<HTMLTextAreaElement>) => {
      setMatrixText(event.target.value);
    },
    []
  );

  const handleHintsChange = useCallback(
    (event: ChangeEvent<HTMLTextAreaElement>) => {
      setHintsText(event.target.value);
    },
    []
  );

  const canSubmit =
    mode === "sample" ||
    (matrixText.trim().length > 0 && hintsText.trim().length > 0);

  return (
    <div className="w-full">
      <div className="border-border bg-card shadow-card rounded-xl border p-6">
        <div className="mb-6 space-y-1.5">
          <h2 className="text-card-foreground text-lg font-semibold">
            Load a puzzle
          </h2>
          <p className="text-muted-foreground max-w-md text-sm leading-relaxed">
            Pick a date to load that day&apos;s puzzle from the NYT, or load
            sample data for development.
          </p>
        </div>

        {/* Mode toggle */}
        <div className="border-border bg-muted/40 mb-6 flex gap-2 rounded-lg border p-1">
          <button
            className={`flex-1 rounded-md px-3 py-2 text-sm font-medium transition-colors ${
              mode === "date"
                ? "bg-card text-foreground shadow-sm"
                : "text-muted-foreground hover:text-foreground"
            }`}
            onClick={handleDateMode}
            type="button"
          >
            Real puzzle
          </button>
          <button
            className={`flex-1 rounded-md px-3 py-2 text-sm font-medium transition-colors ${
              mode === "sample"
                ? "bg-card text-foreground shadow-sm"
                : "text-muted-foreground hover:text-foreground"
            }`}
            onClick={handleSampleMode}
            type="button"
          >
            Sample data
          </button>
        </div>

        <div className="space-y-5">
          {mode === "date" ? (
            <>
              <div className="space-y-2">
                <Label htmlFor="puzzle-date">Puzzle date</Label>
                <div className="flex items-center gap-3">
                  <DatePicker
                    completedDates={completedDates}
                    disabled={!datesReady}
                    disabledDates={datesWithData}
                    enabledDateIndicator
                    id="puzzle-date"
                    maxDate={parseLocalDate(latestPuzzleDateISO())}
                    minDate={parseLocalDate(FIRST_PUZZLE_ISO)}
                    onDateChange={handleDatePickerChange}
                    value={parseLocalDate(fetchedDate ?? date)}
                  />
                  {fetching ? (
                    <span className="text-muted-foreground text-xs">
                      Fetching…
                    </span>
                  ) : null}
                  {datesError ? (
                    <Button
                      onClick={onRetryDates}
                      size="sm"
                      type="button"
                      variant="outline"
                    >
                      Couldn&apos;t load saved dates — retry
                    </Button>
                  ) : null}
                </div>
                <p className="text-muted-foreground text-xs">
                  Defaults to today. Puzzles from the last two weeks load
                  automatically from the NYT; for older dates, paste the grid
                  and hints below. Highlighted dates are already saved and open
                  instantly.
                </p>
                <FetchStatusMessages
                  date={date}
                  failedPrefixes={failedPrefixes}
                  fetchError={fetchError}
                  fetchedDate={fetchedDate}
                />
              </div>

              <details className="border-border bg-muted/30 rounded-lg border px-4 py-3">
                <summary className="text-muted-foreground cursor-pointer text-sm font-medium">
                  Paste a sbsolver URL instead (currently blocked)
                </summary>
                <div className="mt-3 space-y-2">
                  <Label htmlFor="puzzle-url">sbsolver URL</Label>
                  <div className="flex gap-2">
                    <Input
                      className="font-mono text-base md:text-sm"
                      id="puzzle-url"
                      inputMode="url"
                      onChange={handleUrlChange}
                      onKeyDown={handleUrlKeyDown}
                      placeholder="https://www.sbsolver.com/nt/…"
                      type="url"
                      value={url}
                    />
                    <Button
                      disabled={fetching || url.trim().length === 0}
                      onClick={handleFetch}
                      type="button"
                      variant="outline"
                    >
                      {fetching ? "Fetching…" : "Fetch"}
                    </Button>
                  </div>
                  <p className="text-foreground rounded-md bg-amber-500/10 px-3 py-2 text-xs">
                    sbsolver currently blocks automated requests, so this fetch
                    will likely fail. Paste the grid and hints by hand instead.
                  </p>
                </div>
              </details>

              {showFields ? (
                <>
                  <div className="space-y-2">
                    <Label htmlFor="matrix">Grid matrix (tab-separated)</Label>
                    <Textarea
                      className="font-mono text-base md:text-sm"
                      id="matrix"
                      onChange={handleMatrixChange}
                      placeholder={MATRIX_PLACEHOLDER}
                      rows={6}
                      value={matrixText}
                    />
                    <p className="text-muted-foreground text-xs">
                      Letters down the left, word lengths across the top. Totals
                      rows/columns are ignored.
                    </p>
                  </div>

                  <LetterSetInput
                    complete={letterSetComplete}
                    onChange={setLetterSet}
                    value={letterSet}
                  />

                  <CenterLetterPicker
                    letters={centerLetterOptions}
                    onChange={setCenterLetter}
                    value={shownCenter}
                  />

                  <div className="space-y-2">
                    <Label htmlFor="hints">Hint list</Label>
                    <Textarea
                      className="font-mono text-base md:text-sm"
                      id="hints"
                      onChange={handleHintsChange}
                      placeholder={HINTS_PLACEHOLDER}
                      rows={4}
                      value={hintsText}
                    />
                    <p className="text-muted-foreground text-xs">
                      {'Format: "PREFIX xN", e.g. DRO x4.'}
                    </p>
                  </div>
                </>
              ) : (
                <button
                  className="text-muted-foreground hover:text-foreground text-sm underline underline-offset-4"
                  disabled={fetching}
                  onClick={handleShowFields}
                  type="button"
                >
                  Enter the puzzle by hand
                </button>
              )}
            </>
          ) : (
            <div className="border-border bg-muted/30 text-muted-foreground space-y-1 rounded-lg border px-4 py-4 text-sm leading-relaxed">
              <p className="text-foreground font-medium">
                Sample puzzle loaded
              </p>
              <p>
                A realistic dummy dataset will be saved under{" "}
                <code className="bg-muted rounded px-1 py-0.5 font-mono text-xs">
                  sbs:sample:*
                </code>{" "}
                — separate from any real puzzle data. Use it to test the
                interface without touching your dated puzzles.
              </p>
            </div>
          )}

          {error ? (
            <p
              className="bg-destructive/10 text-destructive rounded-md px-3 py-2 text-sm"
              role="alert"
            >
              {error}
            </p>
          ) : null}

          <Button
            className="w-full"
            disabled={!canSubmit || saving || fetching}
            onClick={handleLoad}
          >
            {loadButtonLabel(Boolean(saving), mode)}
          </Button>
        </div>
      </div>
    </div>
  );
}
