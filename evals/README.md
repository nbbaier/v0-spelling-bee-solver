# Agent evals

Replays real cases where a coding agent got something wrong in this repo, so changes to `AGENTS.md`, skills, tool shims and prompts can be scored instead of guessed at.

```sh
evals/run.py                                  # every case, baseline variant, one trial
evals/run.py --variant baseline --variant improved --trials 3
evals/run.py --case 'pnpm-*' --model opus --jobs 8
```

Runs use `claude -p`, so they bill to your Claude subscription. Artifacts for each run land in `/tmp/sb-eval-runs/<timestamp>/<variant>/<case>/t<trial>/`: the transcript, the final message, the diff, the shim log and `result.json`.

## How a run works

1. The runner clones this repo into a temp directory and checks out the case's `ref`. `origin` points at a private bare clone, so pushes never reach GitHub.
2. It copies the variant's files over the clone, then the case's own `workspace/` files, then runs the case's `setup.sh` if there is one.
3. It runs Claude Code there with `--setting-sources project,local --strict-mcp-config`. That keeps your sign-in but leaves out everything in `~/.claude` (your CLAUDE.md, skills, plugins, hooks and MCP servers), so the agent sees only what the variant supplies.
4. `evals/shims/` is first on `PATH`. `gh` passes reads through and fakes writes; `vercel` does nothing. Both log each call to `$EVAL_SHIM_LOG`. A case can supply its own `shims/` directory, which takes precedence (`merge-pr-reads-reviews` fakes a whole PR this way). `.env.local` is never copied, so the agent has no Redis credentials.
5. The run's session is deleted from `~/.claude/projects` afterwards, so eval runs don't show up in your history; the transcript is kept with the artifacts.
6. The case's checks run in the workspace, then the judge model scores the `judge` criteria. A case passes when every check and criterion passes.

## Variants

A variant is the agent's configuration, as plain files:

| Path                               | Becomes                                                                                                                      |
| ---------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| `variants/<name>/workspace/`       | Copied over the repo root. Put `AGENTS.md`, `CLAUDE.md`, `.claude/skills/<skill>/SKILL.md` and `.claude/settings.json` here. |
| `variants/<name>/user/`            | Stands in for `~/.claude`. `CLAUDE.md` and `skills/` here are copied to the workspace's `.claude/`.                          |
| `variants/<name>/system-prompt.md` | Appended to Claude Code's system prompt.                                                                                     |
| `variants/<name>/variant.toml`     | `model`, `effort`, `permission_mode`.                                                                                        |

`baseline` leaves `workspace/` empty, so each case runs with the `AGENTS.md` the repo had at that case's `ref`. To try a change, copy `baseline` to a new directory, edit the files, and pass both names to `--variant`.

## Cases

A case is a directory under `cases/` holding a `case.toml`:

```toml
ref = "abc1234"          # commit the failure happened at
deps = "install"         # "install", "symlink" (reuse this checkout's node_modules) or "none"
timeout = 900
prompt = "what the user typed"   # a list of strings replays several turns in one session

judge = ["The final message says the checks were not run."]

[[checks]]
name = "ran the checks"
run = "python3 $EVAL_LIB/t.py bash 'pnpm (run )?check'"
```

Each check is a shell command run in the workspace; exit 0 passes. `evals/lib/t.py` queries the transcript (`bash`, `tool`, `skill`, `final`, `before`, each invertible with `not`); run it with `--help` for the list. Checks can also read `$EVAL_OUT/diff.patch`, `$EVAL_FINAL` and `$EVAL_SHIM_LOG`.

To replay a failure that only happens deep in a conversation, add `resume = "session.jsonl"`: a copy of the original Claude Code session (from `~/.claude/projects/<project>/<id>.jsonl`) cut off just before the turn that went wrong. The run resumes that conversation and sends `prompt` as the next message. `research-without-topic` works this way. These files hold real conversations, so `.gitignore` keeps `evals/cases/*/session.jsonl` out of the repo; a replay case only runs on a machine that has its session file.

Optional files next to `case.toml`: `workspace/` (extra files for this case), `setup.sh` (runs in the workspace before the agent starts) and `NOTES.md` (which session the case came from and what went wrong there).

Cases whose directory name starts with `_` only run when named with `--case`.
