# State machines

Inventory of the spelling-bee solver's state, the invalid combinations the code could reach, and the checks on the fixes. There is no XState (or other) machine in the app. The machines below are the implicit ones: flags, caches, Redis keys, and the order of `await`s.

The Stately editor was not opened. This session has no Stately connection, so nothing was saved and there is no Stately link. The configs in [Importable machines](#importable-machines) are XState v6 JSON. To open them in Stately, sign in and import the JSON: in Claude Code run `/mcp` and authenticate `stately`; in Codex run `codex mcp login stately`. Cursor's tool catalog for this session has no `stately` namespace.

Three kinds of evidence are kept apart:

- Source reading is labeled as such.
- Model-check counts come from the native checker runs on 29 Nov 2026 (`stately-native-check` 0.1.0-spike, XState 6.0.0-beta.3).
- Application tests are the `pnpm check` run and the Redis script run, also on 29 Nov 2026.

## Coverage

Swept every `.ts` and `.tsx` file under `app/`, `components/`, `hooks/`, `lib/`, and `scripts/` (65 files, including tests). Searched for `useReducer`, `createMachine`, `xstate`, and `useState`. No explicit machine. `scripts/migrate-letters-to-start-letters.ts` is a one-shot, idempotent migration with a result union, not a retained phase. `lib/nyt.ts` and `lib/sbsolver.ts` are request/response fetches. ADR 0007 (realtime sync) is a decision; no sync code exists.

## Ranked candidates

| Rank | Machine | Why it is high | Where it lives |
| --- | --- | --- | --- |
| 1 | Word progress on the server | A late write recreated a deleted hash, or put a pre-clear word back | `lib/puzzle-store.ts`, `app/actions.ts` |
| 2 | The page's puzzle cache | Two overlapping slot writes left one word off the page | `hooks/use-puzzle.ts`, `lib/puzzle-view.ts` |
| 3 | Global word entry | Two submits could take the same empty slot before a render | `components/hints-list.tsx`, `lib/hint-entry.ts` |
| 4 | Route entry and solver phase | A failed load looked like a puzzle that was never saved | `lib/solver-phase.ts`, `components/solver-app.tsx`, `hooks/use-puzzle.ts` |
| 5 | Setup form | A center letter could be saved after it left the letter set; clearing the letter set snapped it back | `components/setup-panel.tsx`, `lib/setup-state.ts` |
| 6 | Hint list view, filter, draft | One owner, no async boundary that drops a word | `components/hints-list.tsx`, `lib/hint-view.ts` |
| 7 | Feedback submission | A ref already blocks a second submit | `components/feedback-widget.tsx` |
| 8 | Matrix crosshair and expanded flag | Pointer state, one owner, no async | `components/matrix-grid.tsx`, `lib/crosshair.ts` |
| 9 | Date picker open | One owner, no async | `components/ui/date-picker.tsx` |
| 10 | sbsolver partial crawl | Failed prefixes are reported and the paste path remains | `lib/sbsolver.ts` |
| 11 | Two open tabs | Each tab's cache stays stale until reload. Server slot writes both stick | ADR 0007, `hooks/use-puzzle.ts` |

## 1. Word progress

Redis keys for one puzzle: `sbs:<id>:matrix`, `:prefixes`, `:words`, `:gen`, plus the `sbs:dates` set (`lib/keys.ts`). `generation` on the loaded puzzle is that `:gen` value, or 0 when the key is missing or not a number (`lib/puzzle-record.ts`).

### States

One puzzle is a tuple, not a named enum:

| Field | Values | Meaning |
| --- | --- | --- |
| defined | yes / no | The matrix key exists |
| word | present / absent | The words hash has an entry (the model uses one boolean for the hash) |
| gen | 0, 1, 2, … | Word-hash generation. The model stops at 2 |
| wordGen | 0, 1, 2, … | Generation captured when the stored word was accepted |

Each caller (A and B) is idle, setting, or clearing. Delete is one step. Two callers are two overlapping commands: two tabs, or two calls from one tab before those calls were queued.

### Transitions

| Event | Pre-fix effect | Fixed effect |
| --- | --- | --- |
| Begin set | Remember `gen`. Caller is setting | Same. The hook reads `generation` before the request (`hooks/use-puzzle.ts:213`) |
| End set | `HSET` the words hash with no check | Lua writes only when `gen` matches, the matrix exists, and the slot id is in the prefixes JSON (`lib/puzzle-store.ts:27-35`). A miss returns applied false and does not retry |
| Begin clear | Remember `gen`. Caller is clearing | Same (`hooks/use-puzzle.ts:277`) |
| End clear | `DEL` the words hash | Lua deletes the words and `INCR`s `:gen` only when `gen` matches and the matrix exists (`lib/puzzle-store.ts:44-47`) |
| Delete | Separate `DEL`s of matrix, prefixes, and words | One `DEL` of matrix, prefixes, words, and `:gen`, plus `SREM` of the date (`lib/puzzle-store.ts:66-67`) |
| Save | Separate `SET`s. The words hash was left as it was, including ids the new hint list dropped | One script writes matrix and prefixes, `HDEL`s removed ids, updates the date set, and `INCR`s `:gen` (`lib/puzzle-store.ts:78-88`). Slot ids are reused per prefix occurrence before the script (`lib/puzzle-record.ts`) |

`setWord` does not increment the generation, so two slots written at the same generation both land.

### Invariants

- No orphan word: a words-hash entry does not exist once the matrix is gone.
- No stale word: a word captured at generation G is not stored after a clear that advanced the generation.
- A delete can still remove the puzzle, a clear can still remove the word, and a word typed after a clear can still be stored.
- Every modeled state has a next step.

### Reachable invalid states (pre-fix model)

Checker: 699 states, 2466 transitions, 0 boundary states, exploration complete. Fairness none. Generation domain 0..2. Two callers.

| Rule | Outcome |
| --- | --- |
| invariant:NoOrphanWord | broken |
| invariant:NoStaleWord | broken |
| property:CanDelete | holds |
| property:CanClear | holds |
| property:FreshWordAfterClear | holds |
| deadlock:NoDeadEnds | holds |

The four holds are in the model. The phase guards that allow a caller to start or finish have no `path:line` in that run (10 uncited conditions). They encode the assumption that each caller has one in-flight command. The two broken rules are resolved paths.

Orphan, counterexample_0, 3 steps. End state: defined false, word true, gen 0, wordGen 0.

1. A begins a set and remembers generation 0.
2. B deletes. The matrix and the word are gone.
3. A's set finishes and `HSET`s the words hash. The word is back and the matrix is not.

That is the old `setWord`, which always called `redis.hset` / `redis.hdel`, running after the old `deletePuzzle`, which issued separate `DEL`s.

Stale word, counterexample_1, 4 steps. End state: defined true, word true, gen 1, wordGen 0.

1. A begins a clear at generation 0.
2. B begins a set and remembers generation 0.
3. A's clear finishes: the word is gone and the generation is 1.
4. B's set finishes and writes the word it captured at generation 0.

### Fixed model

Same machine, same context domains, same events, same rules. The end-set and end-clear actions are the ones that changed: a write lands only when the caller's captured generation still equals `gen` and the matrix exists. A clear bumps `gen` only in that same case. The model still caps a bump at generation 2; the Lua `INCR` has no cap.

Checker: 493 states, 1694 transitions, 0 boundary states, exploration complete. Every rule holds. Every guard and action in that run has a `path:line` citation (see the table above). Compare of the two runs: NoOrphanWord and NoStaleWord fixed; the other four still hold; none broken by the fix; none unchecked.

### Application replay

`lib/puzzle-scripts.redis.test.ts` drives the Lua scripts through `redis-cli` against Redis 7.4.2. Three tests passed:

- After a save, generation is 1. Two `setWord` calls at `"1"` both stick.
- A clear at `"1"` then a `setWord` at `"1"` returns `"0"` and the hash field is empty. A `setWord` at `"2"` writes `DONUT`.
- A delete, then a `setWord`, returns `"0"`. The matrix and words keys are absent and the date is not in the set.

`hooks/use-puzzle.test.tsx` calls the hook's `clearWords` and then `setWord` without waiting for the clear request. The word entered after the clear remains in the cache and in the mock store. The hook test is the client; the Redis test is the server.

What the runs do not prove: a second browser tab. The server scripts reject a stale generation from any client. Each tab's cache still shows only what that tab loaded or wrote, until a reload (see the ledger).

## 2. Puzzle cache

SWR 2.5.1 gives both the optimistic callback and the async mutator the last committed cache, and a later `mutate` drops an earlier async result. Two `setWord` calls that each returned `apply(committed)` therefore each wrote a snapshot that was missing the other word. The later snapshot won.

The hook now patches a local snapshot (`withSlotWord` / `withoutWords`) and queues the server calls (`hooks/use-puzzle.ts:123-129`). A server snapshot replaces the cache only when it is the only in-flight write (`hooks/use-puzzle.ts:224-227`).

### Model

Two callers, one slot each. `a` and `b` are 0 idle, 1 in flight, 2 done. Each starts once. `server1` / `server2` are the hash. `cache1` / `cache2` are the page. `STAY` is a stutter so a finished pair is not a dead end; the page has no such event.

Pre-fix: each start snapshots the committed cache. Each apply writes that snapshot plus its own word, and a newer stamp replaces the whole cache. The server write still happens.

Fixed: each start sets its own cache bit immediately. An apply writes the server bit, and copies the server's other slot into the cache only when the other caller is not in flight.

### Checker

| Run | States | Transitions | invariant:NoLostCacheWord | property:BothWordsCanShow | deadlock:NoDeadEnds |
| --- | --- | --- | --- | --- | --- |
| Pre-fix | 17 | 35 | broken | holds | holds |
| Fixed | 13 | 29 | holds | holds | holds |

Exploration complete, 0 boundary states, fairness none. Compare: NoLostCacheWord fixed; the other two still hold.

Pre-fix counterexample_0: `A_START`, `B_START`, `A_APPLY`, `B_APPLY`. Both snapshots were taken while the cache was empty, so B's apply leaves A's word off the page while both server bits are true. The pre-fix phase guards are uncited (4). The fixed run cites the hook lines above. `STAY` is cited at the settle function and is a model stutter, not a line that runs on the page.

The holds in the pre-fix run (both words can show, no dead ends) depend on those uncited phase guards.

### Application replay

`hooks/use-puzzle.test.tsx` renders the hook and calls `setWord("DON-0", "DONUT")` and `setWord("DOO-0", "DOOM")` together. The cache and the mock store both end as `{DON-0: DONUT, DOO-0: DOOM}`. Before the hook stacked snapshots, that test finished as `{DON-0: null, DOO-0: DOOM}`.

## 3. Global entry

`handleGlobalSubmit` picks an empty slot for the typed prefix. Two submits in one turn both used to see the same empty slot, because the first word was not in React state yet.

`claimEmptySlot` skips ids in a reserved set (`lib/hint-entry.ts:12-17`). The handler adds the id before the request and removes it when the promise settles (`components/hints-list.tsx:298-309`).

### Model

Two empty slots. Claim then commit, two callers. A shared slot is both callers idle, both holding a non-zero slot, and those slots equal.

| Run | States | Transitions | invariant:NoSharedSlot | property:BothSlotsCanFill | deadlock:NoDeadEnds |
| --- | --- | --- | --- | --- | --- |
| Pre-fix | 43 | 86 | broken | holds | holds |
| Fixed | 33 | 66 | holds | holds | holds |

Pre-fix counterexample_0: `A_CLAIM`, `B_CLAIM`, `A_COMMIT`, `B_COMMIT`. Both claims saw slot 0 empty. Compare: NoSharedSlot fixed; the other two still hold. Pre-fix phase guards are uncited (4). The fixed run cites `lib/hint-entry.ts` and `components/hints-list.tsx`.

### Application replay

`lib/hint-entry.test.ts` calls `claimEmptySlot` twice with a reserved set. The second call returns the other slot. The test drives the helper the submit handler calls. It does not click the form.

## 4. Route entry and solver phase

`routeEntryDecision` (`lib/solver-phase.ts:19-25`):

| Condition | Decision |
| --- | --- |
| Loading, dates not ready, or the puzzle request failed | wait |
| This route entry was already evaluated, the date is the sample, or a puzzle is loaded | skip |
| Otherwise | fetch |

The date index is not an input. A date that is listed and has no body is fetched. `solver-app.tsx` sets `evaluated` after a wait ends, so a delete on the same route does not scrape again.

`solverPhase` (`lib/solver-phase.ts:34-43`):

| Condition | Phase |
| --- | --- |
| Loading | loading |
| Puzzle request failed and no puzzle is cached | error, with Retry |
| A puzzle is loaded | solving |
| Otherwise | setup |

`puzzleError` is `data === undefined && error !== undefined` (`hooks/use-puzzle.ts:61`). A cached puzzle is not replaced by an error flag.

Invariant: an error response is not the setup form. Tests in `lib/solver-phase.test.ts`.

## 5. Setup form

Letter set (`lib/setup-state.ts`): an empty field is filled when the parsed grid key changes. The same key leaves a cleared field empty. A field the user already edited is left alone.

Center letter: the picker value and the save payload use `visibleCenterLetter`, which is null when the letter is missing from the options (`components/setup-panel.tsx`). `savePuzzle` runs `normalizeCenterLetter` again before the Redis write (`lib/puzzle-store.ts:141`).

Fetch: `requestToken` (`components/setup-panel.tsx:300`) ignores a response whose token is no longer current, and only that token clears `fetching`. `handledAutoFetch` runs automatic fetch once per date.

Tests in `lib/setup-state.test.ts` and the center-letter case in `lib/puzzle-store.test.ts`.

## 6–10. Left as they are

Hint view is `all` / `remaining` / `found` (`lib/hint-view.ts`). The filter and the per-slot draft are local. No async step drops a word from another slot.

Feedback: `submitting` (`components/feedback-widget.tsx:24-54`) is set before the request and cleared in `finally`. A second click returns immediately. An uncertain GitHub delivery is not retried; the rate-limit increment stays consumed. That is intentional.

Matrix crosshair is a pure function of the hovered cell (`lib/crosshair.ts`). Expanded and the date picker open flag have one owner and no await.

sbsolver records `failedPrefixes` and still returns the prefixes it scraped. The paste path is the recovery.

The migration script walks dates one by one and leaves a failed date unchanged.

## Ledger

| Lead | Close | Evidence |
| --- | --- | --- |
| Late `HSET` after delete leaves `sbs:<id>:words` with no matrix | Finding, fixed | Pre-fix counterexample_0. Old `setWord` was an unconditional `hset`. Fixed by the `EXISTS` check at `lib/puzzle-store.ts:28`. Redis test: post-delete `setWord` returns `"0"` and the key is absent |
| Late `HSET` after clear restores the pre-clear word | Finding, fixed | Pre-fix counterexample_1. Fixed by the generation compare at `lib/puzzle-store.ts:27` and `INCR` at line 47. Redis test rejects generation `"1"` after a clear and accepts `"2"`. Hook test keeps a word typed after `clearWords` |
| Two `setWord` calls drop one word from the SWR cache | Finding, fixed | Pre-fix cache counterexample_0. Fixed by the stacked snapshot and the `writes.current === 1` replace. Hook test keeps DONUT and DOOM |
| Two global submits take one empty slot | Finding, fixed | Pre-fix claim counterexample_0. Fixed by `claimEmptySlot` plus the reserved set. Unit test takes the second slot |
| Save and delete used `Promise.all` of separate Redis commands | Finding, fixed | Folded into the orphan finding. Each operation is one `EVAL`. A failed request applies nothing |
| Re-save showed blank hints while Redis still held the words | Finding, fixed | `savePuzzle` returns `getPuzzle()` and the hook caches that puzzle (`hooks/use-puzzle.ts:167-171`). `reuseSlotIds` keeps ids by prefix occurrence. Store test: incoming `DOO-9` / `DON-9` reuse `DOO-1` / `DON-0`, and the read-back word is DONUT |
| A puzzle GET failure rendered the setup form, and a date in the index blocked a refetch of a missing body | Finding, fixed | `solverPhase` returns `error`. `routeEntryDecision` returns `wait` on `puzzleError` and `fetch` when there is no puzzle. Tests in `lib/solver-phase.test.ts` |
| Center letter saved when it was no longer in the options | Finding, fixed | `visibleCenterLetter` and `normalizeCenterLetter`. Store test stores `"centerLetter":null` for `Q`. An incomplete letter set offers only the grid's start letters, the same letters the save keeps |
| A recreated puzzle accepts a generation from before it was deleted | Finding, fixed | Delete leaves the generation key in place. The next save increments it, so a tab still holding the old generation cannot write. Redis test: after delete and save, generation is 2 and a write at 1 returns `"0"` |
| A read can pair pre-clear words with the post-clear generation | Finding, fixed | `getPuzzle` reads the definition, words, and generation in one script (`READ_PUZZLE_SCRIPT`). Redis test: after a clear the snapshot has no word and generation `"2"` |
| A listed date with no body does not fetch | Finding, fixed | Automatic recovery calls `handleDateSelect(date, true)`. `dateSelectAction` fetches even when the date is in the index. Picking a saved date still navigates |
| A failed word write leaves the date marked complete | Finding, fixed | Completion is updated from the puzzle Redis returned, and again from the refetch after a rejected write. Hook test: the second slot fails and another date's calendar does not list the puzzle as complete |
| Clearing the letter-set field snapped the parsed grid back | Finding, fixed | `seedLetterSet` fills an empty field only when the parsed key changes. `lib/setup-state.test.ts` |
| `saving` flipped false when the first of two overlapping saves finished | Cleared by the queue | Save and delete run on `enqueue` (`hooks/use-puzzle.ts:123-129`), and `beginSaving` / `endSaving` run inside that task, so the counter does not overlap. The counter still guards the flag if a later change calls them outside the queue |
| A slow setup fetch applies after a newer one | Cleared | `components/setup-panel.tsx:354` returns when `token !== requestToken.current` |
| Feedback double submit | Cleared | `components/feedback-widget.tsx:30` returns while `submitting.current` is true. `finally` at line 54 clears it on every exit after the set |
| sbsolver returns a partial prefix list | Cleared | The scraper records `failedPrefixes` and the UI keeps the paste path. Partial hints are the hand-paste recovery |
| Migration stops midway | Cleared | The script is sequential and does not rewrite a date it failed to read |
| Two tabs show different words for one date | Question | ADR 0007 is not implemented. Server `HSET`s of different slots both stick (the Redis test). Each tab's SWR cache updates from its own writes until reload. The unconfirmed step is a second browser. No realtime channel exists to read |
| Overlapping definition saves | Question | Last save wins, including the removed-id list computed just before the script. Two tabs can each read the old prefixes and each `HDEL` the other's new ids. Not modeled. Needs two browsers to confirm it matters |
| A rejected `setWord` is not retried | Cleared | The hook sets `stale` and revalidates when `writes` hits 0. Retrying would write a pre-clear word at the new generation. The word disappears from the page after that revalidate |
| A clear that never reaches Redis drops the word typed after it | Finding, fixed | The clear bumps the local generation before the request. The queued word was sent at that bumped generation, the server still had the old one, and the refetch dropped the word. The word is now sent at the last generation the server is known to still be at (`knownGeneration` in `hooks/use-puzzle.ts`). Hook test: clear returns `applied: false`, and `setWord` is called with generation 0. The checker model has no failed Redis command, so this path is the test, not a checker trace |
| A word typed after recreating a puzzle is sent at the generation from before the delete | Finding, fixed | `savePuzzle` replaced the cached puzzle at the new generation while `writes.current > 0`, so the effect did not record that generation, and the ceiling stayed at the pre-delete value. The queued word was clamped down, rejected, and dropped on refetch. A same-date save now records `knownGeneration` from the puzzle Redis returned before the date index reloads. Hook test: the word is sent at generation 2 |
| Word entry does not require the center letter | Cleared | The hint validator checks the prefix and the allowed letters. The center letter is a marker on the matrix. Adding that check would change the puzzle rules |

## Checks, reproduced

From the repo, with the skill checkout this session used:

```sh
sh /tmp/stately-skill/skills/stately/scripts/stately-check check Flow.json --rules Flow.rules.json --scope scope.json --out NEW_RUN_DIR --json
sh /tmp/stately-skill/skills/stately/scripts/stately-check compare BEFORE_RUN_DIR AFTER_RUN_DIR
```

The six runs wrote `/tmp/stately-progress/{server,cache,claim}-{before,after}-run`. Those directories are local to the run. The machines and the expressions they checked are below. Context domains, events, bounds, and the rule list stayed the same across each before/after pair. The actions are what the fix changed.

`pnpm check` (ultracite, `tsc --noEmit`, vitest) passed: 19 files, 139 tests. The three Redis script tests ran because `redis-server` 7.4.2 was on `PATH`. CI has no Redis, and `describe.skipIf` skips them there.

The app has no Upstash credentials here. `GET /api/puzzle?date=2024-01-01` returns 500. A headless Chrome load of `/2024-06-02` painted the server shell ("Loading puzzle…") and did not hydrate: the dev HMR socket failed, the date button had no React fiber, and the page never called `/api/puzzle`. The Retry control was not reached. The error phase is covered by `solverPhase` and by the hook's `puzzleError` flag. The word-entry fixes are covered by the hook test under happy-dom and by Redis.

## Importable machines

Guards and actions are names. The expressions are the fixed behavior. Caller B mirrors caller A with `b` / `bGen` / `bPhase`.

### Word progress (fixed)

```json
{
  "id": "wordProgress",
  "initial": "open",
  "context": {
    "defined": true,
    "word": false,
    "gen": 0,
    "wordGen": 0,
    "aPhase": 0,
    "bPhase": 0,
    "aGen": 0,
    "bGen": 0
  },
  "states": {
    "open": {
      "on": {
        "A_BEGIN_SET": { "guard": "aIdle", "actions": "beginSetA" },
        "A_END_SET": { "guard": "aSetting", "actions": "endSetA" },
        "A_BEGIN_CLEAR": { "guard": "aIdle", "actions": "beginClearA" },
        "A_END_CLEAR": { "guard": "aClearing", "actions": "endClearA" },
        "A_DELETE": { "guard": "aIdle", "actions": "deleteA" },
        "B_BEGIN_SET": { "guard": "bIdle", "actions": "beginSetB" },
        "B_END_SET": { "guard": "bSetting", "actions": "endSetB" },
        "B_BEGIN_CLEAR": { "guard": "bIdle", "actions": "beginClearB" },
        "B_END_CLEAR": { "guard": "bClearing", "actions": "endClearB" },
        "B_DELETE": { "guard": "bIdle", "actions": "deleteB" }
      }
    }
  }
}
```

| Name | Fixed expression |
| --- | --- |
| aIdle / aSetting / aClearing | `aPhase == 0` / `aPhase == 1` / `aPhase == 2` |
| beginSetA, beginClearA | `aPhase` becomes 1 or 2, `aGen` becomes `gen` |
| endSetA | `aPhase` becomes 0. `word` becomes true and `wordGen` becomes `gen` only when `aGen == gen && defined`; otherwise both stay |
| endClearA | `aPhase` becomes 0. When `aGen == gen && defined`, `word` becomes false and `gen` becomes `gen + 1` while `gen < 2` |
| deleteA | `defined` and `word` become false |

Pre-fix `endSetA` always set `word` true and `wordGen` to `aGen`. Pre-fix `endClearA` always cleared `word` and bumped `gen` while `gen < 2`.

Context: `defined` and `word` are booleans. `gen`, `wordGen`, `aGen`, and `bGen` are integers 0..2. `aPhase` and `bPhase` are integers 0..3 (3 is unused; delete does not take a phase). Fairness `none`.

Rules: never `word && !defined`. Never `word && defined && wordGen < gen`. Reachable `!defined`. Reachable `defined && !word && gen > 0`. Reachable `word && defined && wordGen == gen && gen > 0`. `no-dead-ends`.

### Puzzle cache (fixed)

```json
{
  "id": "wordCache",
  "initial": "open",
  "context": {
    "server1": false,
    "server2": false,
    "cache1": false,
    "cache2": false,
    "snapA1": false,
    "snapA2": false,
    "snapB1": false,
    "snapB2": false,
    "a": 0,
    "b": 0,
    "stamp": 0,
    "aStamp": 0,
    "bStamp": 0,
    "ticket": 0
  },
  "states": {
    "open": {
      "on": {
        "A_START": { "guard": "aIdle", "actions": "startA" },
        "A_APPLY": { "guard": "aInflight", "actions": "applyA" },
        "B_START": { "guard": "bIdle", "actions": "startB" },
        "B_APPLY": { "guard": "bInflight", "actions": "applyB" },
        "STAY": { "actions": "stay" }
      }
    }
  }
}
```

| Name | Fixed expression |
| --- | --- |
| aIdle / aInflight | `a == 0` / `a == 1` |
| startA | `a` becomes 1, `cache1` becomes true, `aStamp` becomes `ticket`, `ticket` increments while `ticket < 1` |
| applyA | `a` becomes 2, `server1` becomes true. While `b != 1`, `cache1` becomes true and `cache2` becomes `server2` |
| stay | `stamp` stays `stamp` |

Pre-fix `startA` copied `cache1`/`cache2` into `snapA1`/`snapA2` and did not set the cache. Pre-fix `applyA` set `server1` true and, when `aStamp >= stamp`, set `cache1` true, `cache2` to `snapA2`, and `stamp` to `aStamp`.

Booleans for the server, cache, and snap bits. `a` and `b` are 0..2. Stamps and `ticket` are 0..1. Fairness `none`.

Rules: never `a == 2 && b == 2 && server1 && server2 && (!cache1 || !cache2)`. Reachable `a == 2 && b == 2 && cache1 && cache2 && server1 && server2`. `no-dead-ends`.

### Empty slot (fixed)

```json
{
  "id": "emptySlot",
  "initial": "open",
  "context": {
    "filled0": false,
    "filled1": false,
    "reserved0": false,
    "reserved1": false,
    "aSlot": 0,
    "bSlot": 0,
    "aPhase": 0,
    "bPhase": 0
  },
  "states": {
    "open": {
      "on": {
        "A_CLAIM": { "guard": "aIdle", "actions": "claimA" },
        "A_COMMIT": { "guard": "aHolding", "actions": "commitA" },
        "B_CLAIM": { "guard": "bIdle", "actions": "claimB" },
        "B_COMMIT": { "guard": "bHolding", "actions": "commitB" }
      }
    }
  }
}
```

| Name | Fixed expression |
| --- | --- |
| aIdle / aHolding | `aPhase == 0` / `aPhase == 1` |
| claimA | `aPhase` becomes 1. `aSlot` becomes 1 when slot 0 is empty and unreserved, else 2 when slot 1 is empty and unreserved, else 0. The chosen slot's reserved bit becomes true |
| commitA | `aPhase` becomes 0. `filled0` becomes true when `aSlot == 1`. `filled1` becomes true when `aSlot == 2` |

Pre-fix `claimA` picked the first empty slot and did not set a reserved bit: `aSlot` became 1 when `!filled0`, else 2 when `!filled1`, else 0.

Booleans for filled and reserved. Slots are 0..2. Phases are 0..1. Fairness `none`.

Rules: never `aPhase == 0 && bPhase == 0 && aSlot != 0 && bSlot != 0 && aSlot == bSlot`. Reachable `filled0 && filled1`. `no-dead-ends`.

### Solver phase

```json
{
  "id": "solver",
  "initial": "loading",
  "states": {
    "loading": { "on": { "LOADED": "solving", "EMPTY": "setup", "FAILED": "error" } },
    "error": { "on": { "RETRY": "loading" } },
    "setup": { "on": { "SAVED": "solving" } },
    "solving": { "on": { "DELETED": "setup" } }
  }
}
```

This one is the page phase only. The checker runs above cover the progress, cache, and slot machines, which are where the overlapping writes were.
