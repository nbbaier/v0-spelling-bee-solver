import "server-only";
import type { StoredMatrix } from "./assemble-puzzle";
import { assemblePuzzle } from "./assemble-puzzle";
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
${READ_PUZZLE_SCRIPT}`;

/** Deletes every entered word and advances the generation. */
export const CLEAR_WORDS_SCRIPT = `
local gen = redis.call('GET', KEYS[4])
if not gen then gen = '0' end
if gen ~= ARGV[1] then return 0 end
if redis.call('EXISTS', KEYS[1]) == 0 then return 0 end
redis.call('DEL', KEYS[3])
redis.call('INCR', KEYS[4])
${READ_PUZZLE_SCRIPT}`;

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
${READ_PUZZLE_SCRIPT}`;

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
  return puzzleFromSnapshot(
    date,
    await redis.eval<string[], unknown>(
      READ_PUZZLE_SCRIPT,
      progressKeys(date),
      []
    )
  );
}

function puzzleFromSnapshot(date: string, value: unknown): Puzzle | null {
  const snapshot = readSnapshot(value);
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

async function writeProgress(
  date: string,
  script: string,
  args: string[]
): Promise<ProgressWrite> {
  const result = await redis.eval<string[], unknown>(
    script,
    progressKeys(date),
    args
  );
  // A clear can succeed with missing prefixes and return a null snapshot.
  if (result === 0 || result === "0") {
    return { applied: false };
  }
  return { applied: true, puzzle: puzzleFromSnapshot(date, result) };
}

/**
 * Sets or clears the entered word for one hint slot.
 * Non-empty values are trimmed and stored uppercase; empty/`null` deletes the hash field.
 */
export function setWord(
  date: string,
  slotId: string,
  word: string | null,
  generation: number
): Promise<ProgressWrite> {
  const cleaned =
    word && word.trim().length > 0 ? word.trim().toUpperCase() : "";
  return writeProgress(date, SET_WORD_SCRIPT, [
    String(generation),
    slotId,
    cleaned,
  ]);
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
export function clearAllWords(
  date: string,
  generation: number
): Promise<ProgressWrite> {
  return writeProgress(date, CLEAR_WORDS_SCRIPT, [String(generation)]);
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
  return writeProgress(date, CLEAR_SLOTS_SCRIPT, [
    String(generation),
    ...slotIds,
  ]);
}

/** Saved puzzle dates, most recent first. Sample is never included. */
export async function listDates(): Promise<string[]> {
  const dates = await redis.smembers(keys.dates());
  return (dates ?? []).sort().reverse();
}

// Bound the work Redis performs atomically while letting the SDK pipeline batches.
const COMPLETION_BATCH_SIZE = 32;

/** One flag per matrix/prefixes/words triple, in input order. Mirrors derive. */
export const READ_COMPLETION_SCRIPT = `
-- Lua %s alone misses non-ASCII whitespace recognized by String.trim().
local function entered(word)
  if not word then return false end
  if word:find('[A-Za-z]') then return true end
  word = word:gsub('%s', '')
  for _, space in ipairs({ '\u00a0', '\u1680', '\u2000', '\u2001', '\u2002', '\u2003',
      '\u2004', '\u2005', '\u2006', '\u2007', '\u2008', '\u2009', '\u200a', '\u2028',
      '\u2029', '\u202f', '\u205f', '\u3000', '\ufeff' }) do
    word = word:gsub(space, '')
  end
  return word ~= ''
end

local function complete(i)
  local matrix = redis.call('GET', KEYS[i])
  local prefixes = redis.call('GET', KEYS[i + 1])
  if not matrix or not prefixes then return 0 end

  matrix = cjson.decode(matrix)
  local letters = matrix.startLetters
  if not letters or letters == cjson.null then letters = matrix.letters end
  local total = 0
  for _, letter in ipairs(letters or {}) do
    local row = matrix.grid[letter] or {}
    for _, length in ipairs(matrix.lengths) do
      total = total + (row[tostring(length)] or 0)
    end
  end
  if total <= 0 then return 0 end

  local ids = {}
  for _, slot in ipairs(cjson.decode(prefixes)) do
    ids[#ids + 1] = slot.id
  end
  if #ids < total then return 0 end
  local found = 0
  -- Bound unpack even when a pasted puzzle has thousands of slots.
  local chunk = 512
  for first = 1, #ids, chunk do
    local last = math.min(first + chunk - 1, #ids)
    local words = redis.call('HMGET', KEYS[i + 2], unpack(ids, first, last))
    for _, word in ipairs(words) do
      if entered(word) then found = found + 1 end
      if found >= total then return 1 end
    end
  end
  return 0
end

local flags = {}
for i = 1, #KEYS, 3 do flags[#flags + 1] = complete(i) end
return flags
`;

/** Derives calendar completion from existing progress, including older puzzles. */
export async function listPuzzleDates(): Promise<PuzzleDates> {
  const dates = await listDates();
  const batches: Promise<number[]>[] = [];
  for (let i = 0; i < dates.length; i += COMPLETION_BATCH_SIZE) {
    const batch = dates.slice(i, i + COMPLETION_BATCH_SIZE);
    const batchKeys = batch.flatMap((date) => [
      keys.matrix(date),
      keys.prefixes(date),
      keys.words(date),
    ]);
    batches.push(
      redis.eval<string[], number[]>(READ_COMPLETION_SCRIPT, batchKeys, [])
    );
  }
  const flags = (await Promise.all(batches)).flat();
  return {
    completedDates: dates.filter((_, index) => flags[index] === 1),
    dates,
  };
}
