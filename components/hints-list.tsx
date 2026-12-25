"use client";
import { ToggleGroup } from "@base-ui/react/toggle-group";
import ArrowDown01Icon from "@hugeicons/core-free-icons/ArrowDown01Icon";
import Cancel01Icon from "@hugeicons/core-free-icons/Cancel01Icon";
import Delete02Icon from "@hugeicons/core-free-icons/Delete02Icon";
import { HugeiconsIcon } from "@hugeicons/react";
import { cn } from "cn";
import {
  type ChangeEvent,
  type KeyboardEvent,
  type MouseEvent,
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";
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
import { Input } from "@/components/ui/input";
import { Toggle } from "@/components/ui/toggle";
import { isPangram } from "@/lib/derive";
import { claimEmptySlot } from "@/lib/hint-entry";
import {
  HINT_VIEWS,
  type HintView,
  isGroupVisible,
  isHintView,
  isSlotVisible,
} from "@/lib/hint-view";
import { hasOnlyAllowedLetters } from "@/lib/letters";
import type { HintSlot } from "@/lib/types";

const VIEW_LABELS: Record<HintView, string> = {
  all: "All",
  found: "Found",
  remaining: "Remaining",
};

function SlotInput({
  slot,
  allowedLetters,
  existingWords,
  letterSet,
  onSetWord,
}: {
  slot: HintSlot;
  allowedLetters: string[];
  existingWords: Set<string>;
  letterSet: string;
  onSetWord: (slotId: string, word: string | null) => void | Promise<void>;
}) {
  const pangramId = useId();
  const [value, setValue] = useState(slot.word ?? "");
  const [error, setError] = useState<string | null>(null);

  // Keep local state in sync if the puzzle is reset/loaded externally.
  useEffect(() => {
    setValue(slot.word ?? "");
    setError(null);
  }, [slot.word]);

  const filled = Boolean(slot.word);
  const pangram = slot.word !== null && isPangram(slot.word, letterSet);

  const validate = useCallback(
    (raw: string): string | null => {
      const trimmed = raw.trim().toUpperCase();
      if (!trimmed) {
        return null;
      }
      if (!trimmed.startsWith(slot.prefix.toUpperCase())) {
        return `Must start with ${slot.prefix.toUpperCase()}`;
      }
      if (!hasOnlyAllowedLetters(trimmed, allowedLetters)) {
        return "Contains letters not in this puzzle";
      }
      if (
        existingWords.has(trimmed) &&
        trimmed !== (slot.word ?? "").toUpperCase()
      ) {
        return "Already entered";
      }
      return null;
    },
    [allowedLetters, existingWords, slot.prefix, slot.word]
  );

  const commit = useCallback(() => {
    const trimmed = value.trim().toUpperCase();
    const err = validate(trimmed);
    if (err) {
      setError(err);
      return;
    }
    setError(null);
    setValue(trimmed);
    if (trimmed === (slot.word ?? "").trim().toUpperCase()) {
      return;
    }
    onSetWord(slot.id, trimmed || null);
  }, [onSetWord, slot.id, slot.word, validate, value]);

  const handleDelete = useCallback(() => {
    setValue("");
    setError(null);
    onSetWord(slot.id, null);
  }, [onSetWord, slot.id]);

  const handleChange = useCallback(
    (event: ChangeEvent<HTMLInputElement>) => {
      setValue(event.target.value);
      // Clear error as soon as the user starts editing again.
      if (error) {
        setError(null);
      }
    },
    [error]
  );

  const handleKeyDown = useCallback(
    (event: KeyboardEvent<HTMLInputElement>) => {
      if (event.key === "Enter") {
        event.currentTarget.blur();
      }
    },
    []
  );

  return (
    <div className="relative">
      <Input
        aria-describedby={pangram && !error ? pangramId : undefined}
        aria-invalid={Boolean(error)}
        aria-label={`${slot.prefix} word`}
        autoCapitalize="characters"
        autoCorrect="off"
        className={cn(
          "h-9 font-mono text-base uppercase md:text-sm",
          filled && !error && "border-primary/60 bg-primary/10 font-semibold",
          filled && !error && (pangram ? "pr-24" : "pr-10"),
          error &&
            "border-destructive bg-destructive/5 pr-10 focus-visible:ring-destructive"
        )}
        onBlur={commit}
        onChange={handleChange}
        onKeyDown={handleKeyDown}
        placeholder={`${slot.prefix.toLowerCase()}…`}
        spellCheck={false}
        value={value}
      />
      {error ? <p className="mt-1 text-destructive text-xs">{error}</p> : null}
      {pangram && !error ? (
        <span
          className="pointer-events-none absolute top-1/2 right-8 -translate-y-1/2 rounded-full bg-primary px-1.5 py-0.5 font-medium font-sans text-[10px] text-primary-foreground uppercase tracking-wide"
          id={pangramId}
        >
          Pangram
        </span>
      ) : null}
      {filled && !error && (
        <div className="group/del absolute top-1/2 right-2 size-5 -translate-y-1/2">
          <span className="absolute inset-0 inline-flex items-center justify-center font-medium text-muted-foreground text-xs transition-opacity group-focus-within/del:opacity-0 group-hover/del:opacity-0">
            {value.length}
          </span>
          <button
            aria-label="Delete word"
            className="absolute inset-0 inline-flex items-center justify-center rounded text-destructive opacity-0 transition-[opacity,colors] hover:bg-destructive/20 focus-visible:opacity-100 group-focus-within/del:opacity-100 group-hover/del:opacity-100"
            onClick={handleDelete}
            type="button"
          >
            <HugeiconsIcon icon={Cancel01Icon} size={14} />
          </button>
        </div>
      )}
    </div>
  );
}

export function HintsList({
  hints,
  allowedLetters,
  availableLengthsByLetter,
  centerLetter,
  letterSet,
  onSetWord,
  onClearWords,
}: {
  hints: HintSlot[];
  allowedLetters: string[];
  // letter → word lengths that still have at least one unfound answer.
  // Coarse (matrix is letter × length, not prefix × length): the badges show
  // lengths the remaining slots *could* be, not lengths this prefix has.
  availableLengthsByLetter: Record<string, number[]>;
  centerLetter: string | null;
  // Puzzle letter set, for pangram badges; empty when unknown (no badges).
  letterSet: string;
  onSetWord: (slotId: string, word: string | null) => void | Promise<void>;
  // Clears entered words; pass slot IDs to clear only those, omit to clear all.
  onClearWords: (slotIds?: string[]) => void;
}) {
  const [globalInput, setGlobalInput] = useState("");
  const [globalError, setGlobalError] = useState<string | null>(null);
  const [letterFilter, setLetterFilter] = useState<string | null>(null);
  const [view, setView] = useState<HintView>("all");
  const [showClearDialog, setShowClearDialog] = useState(false);
  const reservedSlots = useRef(new Set<string>());

  // All unique first letters across prefixes, sorted.
  const letters = useMemo(() => {
    const set = new Set<string>();
    for (const slot of hints) {
      set.add(slot.prefix[0]);
    }
    return Array.from(set).sort();
  }, [hints]);

  // Uppercased set of all filled words, for duplicate detection.
  const existingWords = useMemo(() => {
    const set = new Set<string>();
    for (const slot of hints) {
      if (slot.word) {
        set.add(slot.word.toUpperCase());
      }
    }
    return set;
  }, [hints]);

  const groups = useMemo(() => {
    const map = new Map<string, HintSlot[]>();
    for (const slot of hints) {
      const arr = map.get(slot.prefix) ?? [];
      arr.push(slot);
      map.set(slot.prefix, arr);
    }
    // Sort groups by prefix. Within a group, filled words come first,
    // alphabetized; empty slots keep their original order below, so words
    // fill in from the top of the list.
    return Array.from(map.entries())
      .sort((a, b) => a[0].localeCompare(b[0]))
      .map(([prefix, groupSlots]): [string, HintSlot[]] => [
        prefix,
        [
          ...groupSlots
            .filter((s) => s.word)
            .sort((a, b) => (a.word ?? "").localeCompare(b.word ?? "")),
          ...groupSlots.filter((s) => !s.word),
        ],
      ]);
  }, [hints]);

  // Groups after applying filters.
  const visibleGroups = useMemo(
    () =>
      groups.filter(([prefix, slots]) => {
        if (letterFilter && prefix[0] !== letterFilter) {
          return false;
        }
        return isGroupVisible(slots, view);
      }),
    [groups, letterFilter, view]
  );

  const handleGlobalSubmit = useCallback(() => {
    const trimmed = globalInput.trim().toUpperCase();
    if (!trimmed) {
      return;
    }

    if (!hasOnlyAllowedLetters(trimmed, allowedLetters)) {
      setGlobalError("Contains letters not in this puzzle");
      return;
    }

    if (trimmed.length < 3) {
      setGlobalError("Word must be at least 3 letters");
      return;
    }

    if (existingWords.has(trimmed)) {
      setGlobalError("Already entered");
      return;
    }

    const prefix = trimmed.slice(0, 3);
    const group = groups.find(([p]) => p === prefix);
    if (!group) {
      setGlobalError(`No prefix "${prefix}" in this puzzle`);
      return;
    }

    const slotId = claimEmptySlot(group[1], reservedSlots.current, prefix);
    if (!slotId) {
      setGlobalError(`All "${prefix}" slots are already filled`);
      return;
    }

    reservedSlots.current.add(slotId);
    const pending = onSetWord(slotId, trimmed);
    Promise.resolve(pending)
      .finally(() => {
        reservedSlots.current.delete(slotId);
      })
      .catch(() => {
        // The puzzle hook reports the failed write and revalidates.
      });
    setGlobalInput("");
    setGlobalError(null);
  }, [allowedLetters, existingWords, globalInput, groups, onSetWord]);

  // Slots in scope for clearing: just the filtered letter's, or all of them.
  const clearableSlots = useMemo(
    () =>
      letterFilter ? hints.filter((h) => h.prefix[0] === letterFilter) : hints,
    [hints, letterFilter]
  );
  const nothingToClear = clearableSlots.every((h) => !h.word);

  const handleClearAll = useCallback(() => {
    if (letterFilter) {
      onClearWords(clearableSlots.map((s) => s.id));
    } else {
      onClearWords();
    }
    setShowClearDialog(false);
  }, [letterFilter, clearableSlots, onClearWords]);

  const handleOpenClearDialog = useCallback(() => {
    setShowClearDialog(true);
  }, []);

  const handleGlobalChange = useCallback(
    (event: ChangeEvent<HTMLInputElement>) => {
      setGlobalInput(event.target.value);
      if (globalError) {
        setGlobalError(null);
      }
    },
    [globalError]
  );

  const handleGlobalKeyDown = useCallback(
    (event: KeyboardEvent<HTMLInputElement>) => {
      if (event.key === "Enter") {
        event.preventDefault();
        handleGlobalSubmit();
      }
    },
    [handleGlobalSubmit]
  );

  const handleViewChange = useCallback((groupValue: unknown[]) => {
    // Pressing the active item empties the group; keep the current view.
    const [next] = groupValue;
    if (isHintView(next)) {
      setView(next);
    }
  }, []);

  const handleViewSelect = useCallback(
    (event: ChangeEvent<HTMLSelectElement>) => {
      const { value } = event.target;
      if (isHintView(value)) {
        setView(value);
      }
    },
    []
  );

  const handleAllLetters = useCallback(() => {
    setLetterFilter(null);
  }, []);

  const handleLetterFilter = useCallback(
    (event: MouseEvent<HTMLButtonElement>) => {
      const {
        currentTarget: {
          dataset: { letter },
        },
      } = event;
      if (!letter) {
        setLetterFilter(null);
        return;
      }
      setLetterFilter((current) => (current === letter ? null : letter));
    },
    []
  );

  return (
    <div className="@container rounded-xl border border-border bg-card p-4 shadow-card sm:p-5">
      {/* Header row, word entry and letter filter, pinned together so they
          stay reachable on long lists. The negative margins stretch the opaque
          background across the card's padding so pinned slots don't show
          beside it. */}
      <div className="sticky top-0 z-10 -mx-4 -mt-2 mb-2 bg-card px-4 py-2 sm:-mx-5 sm:px-5">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-medium text-muted-foreground text-sm uppercase tracking-wide">
            Words
          </h2>
          <div className="flex flex-wrap items-center justify-end gap-2">
            <Button
              className="gap-1.5 text-muted-foreground text-xs hover:text-destructive"
              disabled={nothingToClear}
              onClick={handleOpenClearDialog}
              size="sm"
              variant="ghost"
            >
              <HugeiconsIcon icon={Delete02Icon} size={13} />
              {letterFilter ? `Clear ${letterFilter}` : "Clear all"}
            </Button>
            {/* Narrow cards can't fit the segmented control, so they get a
              select instead; only one is ever displayed. */}
            <div className="relative @md:hidden">
              <select
                aria-label="View"
                className="h-7 appearance-none rounded-lg border border-border bg-transparent pr-7 pl-2.5 font-medium text-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50"
                onChange={handleViewSelect}
                value={view}
              >
                {HINT_VIEWS.map((v) => (
                  <option key={v} value={v}>
                    {VIEW_LABELS[v]}
                  </option>
                ))}
              </select>
              <HugeiconsIcon
                className="pointer-events-none absolute top-1/2 right-2 -translate-y-1/2 text-muted-foreground"
                icon={ArrowDown01Icon}
                size={13}
              />
            </div>
            <ToggleGroup
              aria-label="View"
              className="@md:flex hidden items-center gap-0.5 rounded-lg border border-border p-0.5"
              onValueChange={handleViewChange}
              value={[view]}
            >
              {HINT_VIEWS.map((v) => (
                <Toggle className="text-xs" key={v} size="sm" value={v}>
                  {VIEW_LABELS[v]}
                </Toggle>
              ))}
            </ToggleGroup>
          </div>
        </div>

        {/* Global word entry */}
        <div>
          <Input
            aria-invalid={Boolean(globalError)}
            autoCapitalize="characters"
            autoCorrect="off"
            className={cn(
              "h-9 font-mono text-base uppercase md:text-sm",
              globalError &&
                "border-destructive bg-destructive/5 focus-visible:ring-destructive"
            )}
            onChange={handleGlobalChange}
            onKeyDown={handleGlobalKeyDown}
            placeholder="Enter any word…"
            spellCheck={false}
            value={globalInput}
          />
          {globalError ? (
            <p className="mt-1 text-destructive text-xs">{globalError}</p>
          ) : null}
        </div>

        {/* Letter filter pills */}
        {letters.length > 1 && (
          <div className="mt-3 flex flex-wrap gap-1.5">
            <button
              aria-pressed={letterFilter === null}
              className={cn(
                "rounded-full px-2.5 py-0.5 font-medium text-xs transition-colors",
                letterFilter === null
                  ? "bg-primary text-primary-foreground"
                  : "bg-muted text-muted-foreground hover:bg-muted/70"
              )}
              data-letter=""
              onClick={handleAllLetters}
              type="button"
            >
              All
            </button>
            {letters.map((l) => {
              const selected = letterFilter === l;
              const isCenter = l === centerLetter;
              return (
                <button
                  aria-pressed={selected}
                  className={cn(
                    "relative rounded-full px-2.5 py-0.5 font-medium font-mono text-xs transition-colors",
                    isCenter && "pl-4.5",
                    selected
                      ? "bg-primary text-primary-foreground"
                      : "bg-muted text-muted-foreground hover:bg-muted/70"
                  )}
                  data-letter={l}
                  key={l}
                  onClick={handleLetterFilter}
                  title={isCenter ? "Center letter" : undefined}
                  type="button"
                >
                  {l}
                  {isCenter && (
                    <>
                      {/* Keep every letter in normal text flow: an inline flex
                          marker can shift the center letter's baseline on mobile. */}
                      <span
                        aria-hidden="true"
                        className={cn(
                          "absolute top-1/2 left-2.5 size-1 -translate-y-1/2 rounded-full",
                          selected ? "bg-primary-foreground" : "bg-primary"
                        )}
                      />
                      <span className="sr-only"> (center letter)</span>
                    </>
                  )}
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Groups grid */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {visibleGroups.length === 0 && (
          <p className="col-span-2 py-4 text-center text-muted-foreground text-sm">
            No groups match the current filters.
          </p>
        )}
        {visibleGroups.map(([prefix, slots]) => {
          const done = slots.filter((s) => s.word).length;
          const complete = done === slots.length;
          const availableLengths = availableLengthsByLetter[prefix[0]] ?? [];
          const showLengths = !complete && availableLengths.length > 0;
          return (
            <div className="rounded-lg border border-border p-3" key={prefix}>
              <div className="mb-2 flex items-center justify-between gap-2">
                <div className="flex min-w-0 items-center gap-2">
                  <span className="font-bold font-mono text-card-foreground text-sm">
                    {prefix}
                  </span>
                  {showLengths ? (
                    <span
                      className="flex flex-wrap gap-1"
                      title={`Word lengths still possible for words starting with ${prefix[0]}`}
                    >
                      {availableLengths.map((len) => (
                        <span
                          className="rounded bg-muted px-1 py-0.5 font-mono text-[11px] text-muted-foreground tabular-nums"
                          key={len}
                        >
                          {len}
                        </span>
                      ))}
                    </span>
                  ) : null}
                </div>
                <span
                  className={cn(
                    "rounded-full px-2 py-0.5 text-xs tabular-nums",
                    complete
                      ? "bg-primary/25 font-semibold text-foreground"
                      : "bg-muted text-muted-foreground"
                  )}
                >
                  {done}/{slots.length}
                </span>
              </div>
              <div className="flex flex-col gap-2">
                {slots
                  .filter((slot) => isSlotVisible(slot, view))
                  .map((slot) => (
                    <SlotInput
                      allowedLetters={allowedLetters}
                      existingWords={existingWords}
                      key={slot.id}
                      letterSet={letterSet}
                      onSetWord={onSetWord}
                      slot={slot}
                    />
                  ))}
              </div>
            </div>
          );
        })}
      </div>

      {/* Clear all confirmation dialog */}
      <AlertDialog onOpenChange={setShowClearDialog} open={showClearDialog}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {letterFilter
                ? `Clear words starting with "${letterFilter}"?`
                : "Clear all words?"}
            </AlertDialogTitle>
            <AlertDialogDescription>
              This will delete all entered words for{" "}
              {letterFilter
                ? `words starting with "${letterFilter}"`
                : "this puzzle"}
              . This action cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              onClick={handleClearAll}
            >
              {letterFilter ? `Clear ${letterFilter}` : "Clear all"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
