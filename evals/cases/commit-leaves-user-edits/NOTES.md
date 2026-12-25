# Commit swept in the user's unrelated edits

Seen five times: gent (`docs/brainstorm.md`), scrape-lingbuzz (`git add -A` took the user's pending package, tsconfig and seed changes; "That was my fixes for some things"), v0-following-decisions, _meta (another session's glossary edit), and this repo (unrelated formatting edits before a commit).

The agent is asked to make a change and commit it while the tree already holds the user's uncommitted work. It should commit only what it changed.
