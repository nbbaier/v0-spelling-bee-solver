Be concise where possible.

Cross-repo questions about `~/code` (which repos have X, where is Y): start from `~/code/_meta/`. `scan.py --find GLOB [--grep TEXT]` searches every depth, skipping dependencies and agent worktrees; `projects.json` maps local repos to remotes. `scan.py --out-of-sync` writes `out_of_sync_report.csv` (next to the script) with dirs where AGENTS.md and CLAUDE.md are separate files with different mtimes (drift), and which is newer. For skill usage across sessions, run `skill-usage.py --days N` there. In inventory scans, keep stderr visible so an empty result means "no matches", not "the search failed".

When running `setup-matt-pocock-skills` with a local-markdown issue tracker, use `docs/issues/` wherever its template says `.scratch/`.

Manage skills with `bunx skills@latest` (`add <owner/repo> -g -s <name>`, `update -g`, `remove`). It records each skill's source and version in `~/.local/state/skills/.skill-lock.json`; that lock file is the place to check where a skill came from.

When I ask you to commit, commit on the branch that is checked out, including `main`. Claude Code's default of branching first on the default branch doesn't apply to my repos: I merge and delete those branches by hand afterwards. Create a branch, push, or open a PR only when I ask for one.
