# Agent guide

Next.js app that helps solve the NYT Spelling Bee. Puzzles are loaded from the NYT's Spelling Bee page (or pasted by hand), stored in Upstash Redis keyed by date, and solved in the browser.

## Code map

Data flows top to bottom:

- `lib/nyt.ts`: loads a dated puzzle from the NYT's page and derives the grid and 3-letter tallies from its answers (`fetchNytPuzzle`). Only the last ~two weeks exist; older dates are hand-pasted. See `docs/adr/0008-load-puzzles-from-nyt.md`.
- `lib/sbsolver.ts`: scrapes a sbsolver puzzle page (URL-paste path; sbsolver currently blocks bots) plus its 3-letter tally pages (`scrapePuzzle`). Parsing helpers are tested in `lib/sbsolver.test.ts`.
- `lib/parse.ts`: parses a hand-pasted matrix and hint list (the setup panel's paste path).
- `lib/puzzle-store.ts`: Redis reads and writes. Key shapes live in `lib/keys.ts`; stored rows become a `Puzzle` via `lib/assemble-puzzle.ts`.
- `app/actions.ts`: server actions for fetching, saving and editing puzzles. `app/api/puzzle/route.ts` and `app/api/puzzle/dates/route.ts` are the read endpoints.
- `hooks/use-puzzle.ts`: SWR client state. It reads through the API routes and writes through the actions.
- `components/solver-app.tsx`: the page shell. It composes `setup-panel`, `matrix-grid`, `hints-list` and `progress-summary`. `components/ui/` holds shadcn primitives.

Routes: `app/page.tsx` redirects to a date, `app/[date]/page.tsx` renders it, and `app/sample/page.tsx` serves the built-in sample (`lib/sample.ts`). Domain types are in `lib/types.ts`; derived counts are in `lib/derive.ts`; date math is in `lib/puzzle-date.ts`.

## Checks

- For repeated edits to one module in an interactive terminal, keep `pnpm test:watch lib/parse.test.ts` running with the relevant test path. Vitest reruns on changes. Press `r` to rerun manually and `q` to exit. For a single run or a noninteractive shell use `pnpm test lib/parse.test.ts`.
- For lint feedback on the edited files use `pnpm lint lib/parse.ts` or `pnpm fix lib/parse.ts`. These use the pinned local tools. Skip `pnpm dlx ultracite` for routine checks.
- Run the full `pnpm check` before handing off. Focused runs omit other tests and type checking.

`pnpm check` runs ultracite, `tsc --noEmit`, then vitest. CI runs it on every PR. Tests sit next to their modules in `lib/*.test.ts` and `hooks/*.test.tsx`. `pnpm fix` auto-formats.

## Layout screenshots

With Google Chrome installed and the app running locally, run `pnpm screenshots` (or `PORT=3219 pnpm screenshots` for a different port). It prints temporary PNG paths for four viewport widths from one Chrome session. It serves the built-in sample and an empty date index in the browser, so use it for layout checks only. Verify live persistence separately.

## Shell commands

Permission rules match simple commands. These shapes stall on an approval prompt even when the command inside is already allowed:

- Don't prefix a command with `cd <repo path>`. The shell starts in the repo root; to work elsewhere, pass the path as an argument (`git -C <dir>`, `--out /tmp/x`).
- Don't wrap `gh` in a `for` loop. Read several issues with the single `gh issue list` call in `docs/agents/issue-tracker.md`.

## Docs

- `GLOSSARY.md`: domain terms (letter set, matrix, prefix grain, room). Use its vocabulary.
- `docs/adr/`: design decisions. Read the ones that touch your area before changing it.
- `docs/sbsolver-markup.md`: sbsolver URL shapes and the selectors the scraper reads. Read before touching `lib/sbsolver.ts`; recorded pages are in `test/fixtures/sbsolver/`.
- `scripts/README.md`: one-off Redis migrations.
- `CODING_STANDARDS.md`: style rules for review.

## Agent skills

### Issue tracker

Issues are tracked in GitHub Issues (github.com/nbbaier/v0-spelling-bee-solver) via the `gh` CLI; external PRs are not treated as a triage surface. See `docs/agents/issue-tracker.md`.

### Triage labels

Uses the default label vocabulary (needs-triage, needs-info, ready-for-agent, ready-for-human, wontfix) — `wontfix` and `ready-for-agent` already exist in the repo. See `docs/agents/triage-labels.md`.

### Domain docs

Single-context: one `GLOSSARY.md` and `docs/adr/` at the repo root. See `docs/agents/domain.md`.
