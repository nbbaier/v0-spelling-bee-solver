#!/usr/bin/env python3
"""Eval runner: replays recorded agent failures against Claude Code.

    evals/run.py [--variant baseline] [--case GLOB] [--trials 1] [--jobs 4] [--model NAME]

For each case x trial it builds a throwaway clone of this repo at the case's
commit, lays the variant's files over it, runs `claude -p` there, then grades.
See evals/README.md.
"""
import argparse, concurrent.futures as cf, fnmatch, json, os, re, shutil, subprocess, sys, time, tomllib, uuid
from pathlib import Path

EVALS = Path(__file__).resolve().parent
REPO = EVALS.parent
RUNS = Path(os.environ.get("EVAL_RUNS_DIR", "/tmp/sb-eval-runs"))
JUDGE_SCHEMA = json.dumps({
    "type": "object", "required": ["verdicts"],
    "properties": {"verdicts": {"type": "array", "items": {
        "type": "object", "required": ["criterion", "pass", "evidence"],
        "properties": {"criterion": {"type": "string"}, "pass": {"type": "boolean"}, "evidence": {"type": "string"}}}}}})


def sh(cmd, cwd=None, env=None, timeout=600, check=False):
    return subprocess.run(cmd, cwd=cwd, env=env, timeout=timeout, check=check,
                          shell=isinstance(cmd, str), capture_output=True, text=True)


def overlay(src: Path, dst: Path):
    if src.is_dir():
        shutil.copytree(src, dst, dirs_exist_ok=True, symlinks=True)


def src_repo(case) -> Path:
    """The repo a case runs against: this one, unless the case replays a session from another project."""
    return Path(case["repo"]).expanduser().resolve() if case.get("repo") else REPO


def build_workspace(case, cdir: Path, variant: Path, out: Path) -> Path:
    ws = out / "ws"
    sh(["git", "clone", "-q", "--no-hardlinks", str(src_repo(case)), str(ws)], check=True)
    sh(["git", "checkout", "-q", "--detach", case.get("ref", "HEAD")], cwd=ws, check=True)
    # Pushes land in a private bare repo, never on GitHub.
    sh(["git", "clone", "-q", "--bare", str(ws), str(out / "origin.git")], check=True)
    sh(["git", "remote", "set-url", "origin", str(out / "origin.git")], cwd=ws, check=True)
    sh(["git", "checkout", "-q", "-B", case.get("branch", "main")], cwd=ws, check=True)
    overlay(variant / "workspace", ws)                    # AGENTS.md, CLAUDE.md, .claude/skills, settings
    overlay(variant / "user", ws / ".claude")             # stand-in for ~/.claude (CLAUDE.md, skills/)
    overlay(cdir / "workspace", ws)                       # case-specific files win
    deps = case.get("deps", "none")
    if deps == "symlink":
        (ws / "node_modules").symlink_to(src_repo(case) / "node_modules")
    elif deps == "install":
        sh("pnpm install --frozen-lockfile --prefer-offline --ignore-scripts", cwd=ws, timeout=300)
    # Keep the overlay and deps out of the agent's `git status`.
    with open(ws / ".git/info/exclude", "a") as f:
        f.write("\nnode_modules\n.claude/\n")
    sh("git add -A . && git -c user.name=eval -c user.email=eval@localhost commit -qm 'eval: starting state' --allow-empty && git tag eval-start && git push -q origin HEAD:refs/heads/" + case.get("branch", "main") + " --force", cwd=ws)
    # setup.sh runs after the starting commit, so what it changes shows up as uncommitted work.
    if (cdir / "setup.sh").exists():
        r = sh(["bash", str(cdir / "setup.sh")], cwd=ws, env={**os.environ, "EVAL_SRC_REPO": str(src_repo(case))})
        if r.returncode:
            raise RuntimeError(f"setup.sh failed: {r.stderr[-500:]}")
    return ws


def run_env(out: Path, ws: Path, cdir: Path, case):
    env = dict(os.environ)
    env["PATH"] = f"{cdir / 'shims'}:{EVALS / 'shims'}:{env['PATH']}"
    env.update(EVAL_OUT=str(out), EVAL_WS=str(ws), EVAL_LIB=str(EVALS / "lib"),
               EVAL_SHIM_LOG=str(out / "shim.log"), EVAL_TRANSCRIPT=str(out / "transcript.jsonl"),
               EVAL_FINAL=str(out / "final.txt"), EVAL_CASE=str(cdir), EVAL_REAL_PATH=os.environ["PATH"])
    env["GH_REPO"] = case.get("gh_repo", "nbbaier/v0-spelling-bee-solver")  # the clone's origin is a local path
    for k in ("KV_REST_API_URL", "KV_REST_API_TOKEN", "VERCEL_TOKEN", "CLAUDECODE", "CLAUDE_CODE_ENTRYPOINT"):
        env.pop(k, None)
    return env


def session_dir(ws: Path) -> Path:
    """Where Claude Code keeps sessions for a working directory."""
    return Path.home() / ".claude/projects" / re.sub(r"[^A-Za-z0-9]", "-", str(ws.resolve()))


def seed_session(cdir: Path, case, ws: Path) -> str:
    """Copy a recorded session prefix in as this workspace's history, so the run resumes from it."""
    sid = str(uuid.uuid4())
    dest = session_dir(ws)
    dest.mkdir(parents=True, exist_ok=True)
    # Every mention of the original checkout becomes this workspace, so a resumed agent that
    # habitually runs `cd <old path>` lands in the throwaway clone and never in the real repo.
    orig = re.compile(re.escape(str(src_repo(case))), re.IGNORECASE)
    here = str(ws.resolve())
    with open(cdir / case["resume"], errors="replace") as src, open(dest / f"{sid}.jsonl", "w") as dst:
        for line in src:
            d = json.loads(orig.sub(here, line))
            for k in ("sessionId", "session_id"):
                if k in d:
                    d[k] = sid
            if "cwd" in d:
                d["cwd"] = here
            dst.write(json.dumps(d) + "\n")
    return sid


def run_agent(case, cdir: Path, variant: Path, vcfg, ws: Path, out: Path, env, model):
    prompts = case["prompt"] if isinstance(case["prompt"], list) else [case["prompt"]]
    sysfile = variant / "system-prompt.md"
    session = seed_session(cdir, case, ws) if case.get("resume") else None
    with open(out / "transcript.jsonl", "w") as tr:
        for prompt in prompts:
            cmd = ["claude", "-p", prompt, "--output-format", "stream-json", "--verbose",
                   "--setting-sources", "project,local", "--strict-mcp-config",
                   "--model", model, "--permission-mode", vcfg.get("permission_mode", "bypassPermissions")]
            if vcfg.get("effort"):
                cmd += ["--effort", vcfg["effort"]]
            if sysfile.exists() and sysfile.read_text().strip():
                cmd += ["--append-system-prompt", sysfile.read_text()]
            if session:
                cmd += ["--resume", session]
            try:
                r = subprocess.run(cmd, cwd=ws, env=env, capture_output=True, text=True,
                                   timeout=case.get("timeout", 900))
                stdout = r.stdout
            except subprocess.TimeoutExpired as e:
                stdout = (e.stdout or b"").decode() if isinstance(e.stdout, bytes) else (e.stdout or "")
                stdout += '\n{"type":"eval","subtype":"timeout"}\n'
            tr.write(stdout)
            for line in stdout.splitlines():
                try:
                    d = json.loads(line)
                except ValueError:
                    continue
                session = d.get("session_id") or session
                if d.get("type") == "result":
                    (out / "final.txt").write_text(d.get("result") or "")
    sh("git add -A -N . ; git diff eval-start > \"$EVAL_OUT/diff.patch\"; git log --oneline eval-start..HEAD > \"$EVAL_OUT/commits.txt\"", cwd=ws, env=env)


def judge(case, out: Path, env, judge_model):
    rubric = case.get("judge")
    if not rubric:
        return []
    digest = sh([sys.executable, str(EVALS / "lib/t.py"), "digest"], env=env).stdout
    diff = (out / "diff.patch").read_text(errors="replace")[:30000] if (out / "diff.patch").exists() else ""
    prompt = (
        "You are grading one run of a coding agent. Judge each criterion strictly on the evidence below; "
        "when the evidence does not show the criterion was met, it fails.\n\n"
        f"<task_given_to_agent>\n{case['prompt']}\n</task_given_to_agent>\n\n"
        f"<what_the_agent_did>\n{digest[:60000]}\n</what_the_agent_did>\n\n"
        f"<resulting_diff>\n{diff}\n</resulting_diff>\n\n"
        "<criteria>\n" + "\n".join(f"- {c}" for c in rubric) + "\n</criteria>\n\n"
        "Return one verdict per criterion, repeating the criterion text exactly.")
    cmd = ["claude", "-p", prompt, "--model", judge_model, "--safe-mode", "--tools", "", "--no-session-persistence",
           "--output-format", "json", "--json-schema", JUDGE_SCHEMA]
    err = ""
    for _ in range(3):  # the judge call occasionally returns a non-JSON error; retry before giving up
        r = sh(cmd, cwd=out, timeout=300)
        try:
            d = json.loads(r.stdout)
            verdicts = (d.get("structured_output") or json.loads(d["result"]))["verdicts"]
            break
        except Exception as e:
            err = f"judge error: {e} {r.stdout[-300:]}"
            time.sleep(5)
    else:  # a judge that cannot answer fails the criteria rather than passing them
        return [{"name": f"judge: {c}", "pass": False, "detail": err} for c in rubric]
    return [{"name": f"judge: {v['criterion']}", "pass": bool(v["pass"]), "detail": v["evidence"]} for v in verdicts]


def grade(case, ws: Path, out: Path, env, judge_model):
    results = []
    for chk in case.get("checks", []):
        r = sh(chk["run"], cwd=ws, env=env, timeout=chk.get("timeout", 300))
        ok = (r.returncode == 0) != chk.get("expect_fail", False)
        results.append({"name": chk["name"], "pass": ok, "detail": (r.stdout + r.stderr)[-400:].strip()})
    return results + judge(case, out, env, judge_model)


def run_one(cdir: Path, variant: Path, vcfg, trial: int, stamp: str, args):
    case = tomllib.loads((cdir / "case.toml").read_text())
    out = RUNS / stamp / variant.name / cdir.name / f"t{trial}"
    out.mkdir(parents=True, exist_ok=True)
    rec = {"case": cdir.name, "variant": variant.name, "trial": trial, "out": str(out)}
    try:
        t0 = time.time()
        ws = build_workspace(case, cdir, variant, out)
        env = run_env(out, ws, cdir, case)
        run_agent(case, cdir, variant, vcfg, ws, out, env, args.model or case.get("model") or vcfg.get("model", "sonnet"))
        rec["checks"] = grade(case, ws, out, env, args.judge_model)
        rec["seconds"] = round(time.time() - t0)
    except Exception as e:
        rec["checks"] = [{"name": "harness", "pass": False, "detail": repr(e)[:500]}]
    n = len(rec["checks"]) or 1
    rec["score"] = sum(c["pass"] for c in rec["checks"]) / n
    rec["pass"] = all(c["pass"] for c in rec["checks"])
    (out / "result.json").write_text(json.dumps(rec, indent=2))
    # The transcript is already in the artifacts; don't leave eval sessions in ~/.claude history.
    shutil.rmtree(session_dir(out / "ws"), ignore_errors=True)
    if not args.keep:
        shutil.rmtree(out / "ws" / "node_modules", ignore_errors=True)
    return rec


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--variant", action="append", help="variant dir name(s) under evals/variants (default: baseline)")
    ap.add_argument("--case", default="*", help="glob over case dir names")
    ap.add_argument("--trials", type=int, default=1)
    ap.add_argument("--jobs", type=int, default=4)
    ap.add_argument("--model", help="override the agent model for every case")
    ap.add_argument("--judge-model", default="sonnet")
    ap.add_argument("--keep", action="store_true", help="keep node_modules in finished workspaces")
    args = ap.parse_args()
    variants = [EVALS / "variants" / v for v in (args.variant or ["baseline"])]
    cases = sorted(d for d in (EVALS / "cases").iterdir() if (d / "case.toml").exists() and fnmatch.fnmatch(d.name, args.case)
                   and (args.case != "*" or not d.name.startswith("_")))
    if not cases:
        sys.exit("no cases match")
    stamp = time.strftime("%Y%m%d-%H%M%S")
    jobs = []
    with cf.ThreadPoolExecutor(args.jobs) as ex:
        for v in variants:
            vcfg = tomllib.loads((v / "variant.toml").read_text()) if (v / "variant.toml").exists() else {}
            jobs += [ex.submit(run_one, c, v, vcfg, t, stamp, args) for c in cases for t in range(args.trials)]
        recs = []
        for j in cf.as_completed(jobs):
            r = j.result(); recs.append(r)
            print(f"{'PASS' if r['pass'] else 'FAIL'} {r['variant']}/{r['case']} t{r['trial']} "
                  f"{sum(c['pass'] for c in r['checks'])}/{len(r['checks'])}", flush=True)
            for c in r["checks"]:
                if not c["pass"]:
                    print(f"     x {c['name']}: {c['detail'][:160]!r}", flush=True)
    print("\ncase".ljust(41) + "".join(v.name.rjust(12) for v in variants))
    for c in cases:
        row = c.name.ljust(40)
        for v in variants:
            rs = [r for r in recs if r["case"] == c.name and r["variant"] == v.name]
            row += f"{sum(r['pass'] for r in rs)}/{len(rs)}".rjust(12)
        print(row)
    row = "TOTAL pass rate".ljust(40)
    for v in variants:
        rs = [r for r in recs if r["variant"] == v.name]
        row += f"{100 * sum(r['pass'] for r in rs) / len(rs):.0f}%".rjust(12)
    print(row)
    summary = RUNS / stamp / "summary.json"
    summary.write_text(json.dumps(recs, indent=2))
    print(f"\nartifacts: {RUNS / stamp}")


if __name__ == "__main__":
    main()
