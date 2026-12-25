import "server-only";
import { assemblePuzzle, type StoredMatrix } from "./assemble-puzzle";
import { isPuzzleComplete } from "./derive";
import { isSampleId, keys } from "./keys";
import {
  normalizeCenterLetter,
  parseGeneration,
  reuseSlotIds,
} from "./puzzle-record";
import { redis } from "./redis";
import type { HintSlot, MatrixData, Puzzle, PuzzleDates } from "./types";

/** A word, clear, or delete either landed or was rejected because the puzzle moved. */
export type ProgressWrite =
  | { applied: false }
  | { applied: true; puzzle: Puzzle | null };

/**
 * Sets or clears one slot when the generation still matches and the slot
 * belongs to the stored definition. Does not advance the generation, so two
 * slots can be saved at the same generation without either write rejecting
 * the other.
 */
export const SET_WORD_SCRIPT = `
local gen = redis.call('GET', KEYS[4])
if not gen then gen = '0' end
if gen ~= ARGV[1] then return 0 end
if redis.call('EXISTS', KEYS[1]) == 0 then return 0 end
local prefixes = redis.call('GET', KEYS[2])
if not prefixes then return 0 end
if string.find(prefixes, '"id":"' .. ARGV[2] .. '"', 1, true) == nil then return 0 end
if ARGV[3] == '' then
  redis.call('HDEL', KEYS[3], ARGV[2])
else
  redis.call('HSET', KEYS[3], ARGV[2], ARGV[3])
end
return 1
`;

/** Deletes every entered word and advances the generation. */
export const CLEAR_WORDS_SCRIPT = `
local gen = redis.call('GET', KEYS[4])
if not gen then gen = '0' end
if gen ~= ARGV[1] then return 0 end
if redis.call('EXISTS', KEYS[1]) == 0 then return 0 end
redis.call('DEL', KEYS[3])
redis.call('INCR', KEYS[4])
return 1
`;

/** Deletes the named slots and advances the generation. Slot ids follow ARGV[1]. */
export const CLEAR_SLOTS_SCRIPT = `
local gen = redis.call('GET', KEYS[4])
if not gen then gen = '0' end
if gen ~= ARGV[1] then return 0 end
if redis.call('EXISTS', KEYS[1]) == 0 then return 0 end
for index = 2, #ARGV do
  redis.call('HDEL', KEYS[3], ARGV[index])
end
redis.call('INCR', KEYS[4])
return 1
`;

/**
 * Removes the definition, entered words, and (when asked) the date index.
 * The generation key stays, so the next save advances past any generation
 * an older tab still holds.
 */
export const DELETE_PUZZLE_SCRIPT = `
redis.call('DEL', KEYS[1], KEYS[2], KEYS[3])
if ARGV[1] ~= '' then redis.call('SREM', KEYS[5], ARGV[1]) end
return 1
`;

const READ_WORDS = `
local flat = redis.call('HGETALL', KEYS[3])
local words = {}
for index = 1, #flat, 2 do
  words[flat[index]] = flat[index + 1]
end
`;

/** Reads the definition, entered words, and generation in one step. */
export const READ_PUZZLE_SCRIPT = `
local matrix = redis.call('GET', KEYS[1])
local prefixes = redis.call('GET', KEYS[2])
if (not matrix) or (not prefixes) then
  return 'null'
end
${READ_WORDS}
local gen = redis.call('GET', KEYS[4])
return cjson.encode({
  matrix = cjson.decode(matrix),
  prefixes = cjson.decode(prefixes),
  words = words,
  generation = gen or '0'
})
`;

/**
 * Replaces the definition, drops words for slots the new definition removed,
 * and advances the generation. Other hash fields are left in place.
 * ARGV: matrix JSON, prefixes JSON, removed ids separated by newlines,
 * date to add, date to remove.
 */
export const SAVE_PUZZLE_SCRIPT = `
redis.call('SET', KEYS[1], ARGV[1])
redis.call('SET', KEYS[2], ARGV[2])
if ARGV[3] ~= '' then
  for id in string.gmatch(ARGV[3], '[^\\n]+') do
    redis.call('HDEL', KEYS[3], id)
  end
end
if ARGV[4] ~= '' then redis.call('SADD', KEYS[5], ARGV[4]) end
if ARGV[5] ~= '' then redis.call('SREM', KEYS[5], ARGV[5]) end
local generation = redis.call('INCR', KEYS[4])
${READ_WORDS}
return cjson.encode({ generation = generation, words = words })
`;

function progressKeys(date: string): string[] {
  return [
    keys.matrix(date),
    keys.prefixes(date),
    keys.words(date),
    keys.generation(date),
    keys.dates(),
  ];
}

function writeLanded(value: unknown): boolean {
  return value === 1 || value === "1";
}

interface PuzzleSnapshot {
  generation?: unknown;
  matrix?: StoredMatrix | null;
  prefixes?: HintSlot[] | null;
  words?: Record<string, string> | null;
}

function readSnapshot(value: unknown): PuzzleSnapshot | null {
  let parsed: unknown = value;
  if (typeof value === "string") {
    if (value === "null" || value.length === 0) {
      return null;
    }
    parsed = JSON.parse(value) as unknown;
  }
  if (!parsed || typeof parsed !== "object") {
    return null;
  }
  return parsed as PuzzleSnapshot;
}

/**
 * Loads matrix, prefix slots, and entered words for `date`.
 *
 * Reads the matrix as {@link StoredMatrix} so pre-rename rows (`letters` instead
 * of `startLetters`) still assemble. Returns `null` if matrix or prefixes are missing.
 */
export async function getPuzzle(date: string): Promise<Puzzle | null> {
  const snapshot = readSnapshot(
    await redis.eval<string[], unknown>(
      READ_PUZZLE_SCRIPT,
      progressKeys(date),
      []
    )
  );
  if (!(snapshot?.matrix && snapshot.prefixes)) {
    return null;
  }

  return {
    ...assemblePuzzle(
      date,
      snapshot.matrix,
      snapshot.prefixes,
      snapshot.words ?? null
    ),
    generation: parseGeneration(snapshot.generation),
  };
}

/**
 * Persists the static puzzle definition (matrix + blank prefix slots).
 * Registers `date` in the date index unless it is the sample sentinel.
 * Keeps entered words whose slot ids are reused and drops the rest.
 */
export async function savePuzzle(
  date: string,
  matrix: MatrixData,
  hints: HintSlot[]
): Promise<Puzzle> {
  const existing = await redis.get<HintSlot[]>(keys.prefixes(date));
  const { removedIds, slots } = reuseSlotIds(existing, hints);
  const stored = normalizeCenterLetter(matrix);
  const snapshot = readSnapshot(
    await redis.eval<string[], unknown>(
      SAVE_PUZZLE_SCRIPT,
      progressKeys(date),
      [
        JSON.stringify(stored),
        JSON.stringify(slots),
        removedIds.join("\n"),
        isSampleId(date) ? "" : date,
        "",
      ]
    )
  );
  const generation = parseGeneration(snapshot?.generation);
  if (!(snapshot?.words && generation)) {
    throw new Error("Could not save that puzzle.");
  }
  return {
    ...assemblePuzzle(date, stored, slots, snapshot.words),
    generation,
  };
}

/**
 * Sets or clears the entered word for one hint slot.
 * Non-empty values are trimmed and stored uppercase; empty/`null` deletes the hash field.
 */
export async function setWord(
  date: string,
  slotId: string,
  word: string | null,
  generation: number
): Promise<ProgressWrite> {
  const cleaned =
    word && word.trim().length > 0 ? word.trim().toUpperCase() : "";
  const landed = await redis.eval<string[], number>(
    SET_WORD_SCRIPT,
    progressKeys(date),
    [String(generation), slotId, cleaned]
  );
  if (!writeLanded(landed)) {
    return { applied: false };
  }
  return { applied: true, puzzle: await getPuzzle(date) };
}

/**
 * Deletes a puzzle's matrix, prefixes, and words.
 * Removes `date` from the date index unless it is the sample sentinel.
 */
export async function deletePuzzle(date: string): Promise<ProgressWrite> {
  const landed = await redis.eval<string[], number>(
    DELETE_PUZZLE_SCRIPT,
    progressKeys(date),
    [isSampleId(date) ? "" : date]
  );
  if (!writeLanded(landed)) {
    return { applied: false };
  }
  return { applied: true, puzzle: null };
}

/** Deletes all entered words for a puzzle, leaving the definition in place. */
export async function clearAllWords(
  date: string,
  generation: number
): Promise<ProgressWrite> {
  const landed = await redis.eval<string[], number>(
    CLEAR_WORDS_SCRIPT,
    progressKeys(date),
    [String(generation)]
  );
  if (!writeLanded(landed)) {
    return { applied: false };
  }
  return { applied: true, puzzle: await getPuzzle(date) };
}

/** Deletes entered words for the given slot ids. No-op if `slotIds` is empty. */
export async function clearWordsForSlots(
  date: string,
  slotIds: string[],
  generation: number
): Promise<ProgressWrite> {
  if (!slotIds.length) {
    return { applied: true, puzzle: await getPuzzle(date) };
  }
  const landed = await redis.eval<string[], number>(
    CLEAR_SLOTS_SCRIPT,
    progressKeys(date),
    [String(generation), ...slotIds]
  );
  if (!writeLanded(landed)) {
    return { applied: false };
  }
  return { applied: true, puzzle: await getPuzzle(date) };
}

/** Saved puzzle dates, most recent first. Sample is never included. */
export async function listDates(): Promise<string[]> {
  const dates = await redis.smembers(keys.dates());
  return (dates ?? []).sort().reverse();
}

/** Derives calendar completion from existing progress, including older puzzles. */
export async function listPuzzleDates(): Promise<PuzzleDates> {
  const dates = await listDates();
  const puzzles = await Promise.all(dates.map(getPuzzle));
  return {
    completedDates: dates.filter((_, index) => {
      const puzzle = puzzles[index];
      return puzzle !== null && isPuzzleComplete(puzzle);
    }),
    dates,
  };
}
