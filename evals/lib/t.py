#!/usr/bin/env python3
"""Query a run's transcript from a case check. Reads $EVAL_TRANSCRIPT.

    t.py digest                 readable summary of the run (also what the judge sees)
    t.py bash REGEX             exit 0 if any Bash command matches
    t.py tool NAME [REGEX]      exit 0 if tool NAME was called (input matching REGEX)
    t.py skill NAME             exit 0 if the Skill tool loaded NAME
    t.py final REGEX            exit 0 if the final message matches
    t.py before REGEX_A REGEX_B exit 0 if a Bash command matching A ran before the first matching B
Prefix any query with `not` to invert it.
"""
import json, os, re, sys


def events():
    for line in open(os.environ["EVAL_TRANSCRIPT"], errors="replace"):
        try:
            d = json.loads(line)
        except ValueError:
            continue
        if d.get("parent_tool_use_id"):
            continue
        content = (d.get("message") or {}).get("content")
        if d.get("type") == "assistant":
            for c in content or []:
                if c.get("type") == "text" and c["text"].strip():
                    yield "text", None, c["text"]
                elif c.get("type") == "tool_use":
                    yield "tool", c["name"], c.get("input") or {}
        elif d.get("type") == "user" and isinstance(content, list):
            for c in content:
                if c.get("type") == "tool_result":
                    body = c.get("content")
                    if isinstance(body, list):
                        body = "\n".join(x.get("text", "") for x in body if isinstance(x, dict))
                    yield "result", bool(c.get("is_error")), body or ""
        elif d.get("type") == "user" and isinstance(content, str):
            yield "user", None, content
        elif d.get("type") == "result":
            yield "final", None, d.get("result") or ""
        elif d.get("type") == "eval":
            yield "text", None, f"[harness: {d.get('subtype')}]"


def bash_cmds():
    return [i.get("command", "") for k, n, i in events() if k == "tool" and n == "Bash"]


def query(a):
    q = a[0]
    if q == "bash":
        return any(re.search(a[1], c, re.S) for c in bash_cmds())
    if q == "tool":
        return any(k == "tool" and n == a[1] and (len(a) < 3 or re.search(a[2], json.dumps(i), re.S)) for k, n, i in events())
    if q == "skill":
        return any(k == "tool" and n == "Skill" and i.get("skill", "").split(":")[-1] == a[1] for k, n, i in events())
    if q == "final":
        return bool(re.search(a[1], open(os.environ["EVAL_FINAL"]).read(), re.S | re.I))
    if q == "before":
        cmds = bash_cmds()
        b = next((i for i, c in enumerate(cmds) if re.search(a[2], c, re.S)), len(cmds))
        return any(re.search(a[1], c, re.S) for c in cmds[:b])
    sys.exit(f"unknown query {q}")


def digest():
    for k, n, v in events():
        if k == "text":
            print(f"\nAGENT: {v[:2500]}")
        elif k == "tool":
            key = v.get("command") or v.get("file_path") or v.get("skill") or v.get("pattern") or json.dumps(v)
            print(f"  > {n}: {str(key)[:600]}")
        elif k == "result":
            print(f"    {'!! ERROR ' if n else '= '}{v.strip()[:500 if n else 300]}")
        elif k == "user":
            print(f"\nUSER: {v[:2000]}")
        elif k == "final":
            print(f"\nFINAL MESSAGE: {v[:6000]}")


if __name__ == "__main__":
    args = sys.argv[1:]
    if not args or args[0] in ("-h", "--help"):
        sys.exit(__doc__)
    if args[0] == "digest":
        digest(); sys.exit(0)
    invert = args[0] == "not"
    ok = query(args[1:] if invert else args)
    sys.exit(0 if ok != invert else 1)
