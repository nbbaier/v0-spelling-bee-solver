import type { ChildProcess } from "node:child_process";
import { spawn, spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it as test } from "vitest";
import {
  CLEAR_SLOTS_SCRIPT,
  CLEAR_WORDS_SCRIPT,
  DELETE_PUZZLE_SCRIPT,
  READ_COMPLETION_SCRIPT,
  READ_PUZZLE_SCRIPT,
  SAVE_PUZZLE_SCRIPT,
  SET_WORD_SCRIPT,
} from "./puzzle-store";

const hasRedis =
  spawnSync("redis-server", ["--version"], { encoding: "utf8" }).status === 0;

function redisCli(port: number, args: string[]): string {
  const result = spawnSync("redis-cli", ["-p", String(port), ...args], {
    encoding: "utf8",
  });
  if (result.status !== 0) {
    throw new Error(result.stderr || result.stdout || "redis-cli failed");
  }
  return result.stdout.trim();
}

function evalScript(
  port: number,
  dir: string,
  script: string,
  keys: string[],
  args: string[]
): string {
  const file = join(dir, `script-${Math.random().toString(16).slice(2)}.lua`);
  writeFileSync(file, script);
  return redisCli(port, ["--eval", file, ...keys, ",", ...args]);
}

describe.skipIf(!hasRedis)("puzzle progress scripts", () => {
  const port = 18_000 + Math.floor(Math.random() * 10_000);
  const dir = mkdtempSync(join(tmpdir(), "sbs-redis-"));
  let server: ChildProcess | undefined;
  const keys = [
    "sbs:2024-01-01:matrix",
    "sbs:2024-01-01:prefixes",
    "sbs:2024-01-01:words",
    "sbs:2024-01-01:gen",
    "sbs:dates",
  ];
  const matrix = JSON.stringify({
    centerLetter: "O",
    grid: { D: { 4: 1 } },
    lengths: [4],
    letterSet: "DONUTXY",
    pangramCount: null,
    startLetters: ["D"],
  });
  const prefixes = JSON.stringify([
    { id: "DON-0", prefix: "DON", word: null },
    { id: "DOO-0", prefix: "DOO", word: null },
  ]);

  beforeAll(async () => {
    server = spawn(
      "redis-server",
      [
        "--port",
        String(port),
        "--bind",
        "127.0.0.1",
        "--save",
        "",
        "--appendonly",
        "no",
        "--daemonize",
        "no",
        "--protected-mode",
        "no",
        "--dir",
        dir,
      ],
      { stdio: "ignore" }
    );
    const waitUntilReady = async (attempt: number): Promise<void> => {
      const ping = spawnSync("redis-cli", ["-p", String(port), "PING"], {
        encoding: "utf8",
      });
      if (ping.stdout.trim() === "PONG") {
        return;
      }
      if (attempt >= 49) {
        throw new Error("redis-server did not start");
      }
      await new Promise((resolve) => {
        setTimeout(resolve, 50);
      });
      await waitUntilReady(attempt + 1);
    };
    await waitUntilReady(0);
  });

  afterAll(() => {
    server?.kill();
    rmSync(dir, { force: true, recursive: true });
  });

  function snapshot(script = READ_PUZZLE_SCRIPT, args: string[] = []) {
    return JSON.parse(evalScript(port, dir, script, keys, args));
  }

  test("returns the remaining words after selective clears and single-word removal", () => {
    redisCli(port, ["FLUSHDB"]);
    redisCli(port, ["MSET", keys[0], matrix, keys[1], prefixes]);
    expect(snapshot(SET_WORD_SCRIPT, ["0", "DON-0", "DONUT"])).toEqual(
      snapshot()
    );
    expect(snapshot(SET_WORD_SCRIPT, ["0", "DOO-0", "DOOM"])).toEqual(
      snapshot()
    );
    expect(snapshot(CLEAR_SLOTS_SCRIPT, ["0", "DON-0"])).toEqual(snapshot());
    expect(redisCli(port, ["HGETALL", keys[2]])).toBe("DOO-0\nDOOM");
    expect(snapshot(SET_WORD_SCRIPT, ["1", "DOO-0", ""])).toEqual(snapshot());
    expect(redisCli(port, ["EXISTS", keys[2]])).toBe("0");
  });

  test("rejects missing matrices but still clears when only prefixes are missing", () => {
    redisCli(port, ["FLUSHDB"]);
    expect(evalScript(port, dir, CLEAR_WORDS_SCRIPT, keys, ["0"])).toBe("0");
    redisCli(port, ["SET", keys[0], matrix]);
    expect(
      evalScript(port, dir, SET_WORD_SCRIPT, keys, ["0", "DON-0", "DONUT"])
    ).toBe("0");
    expect(evalScript(port, dir, CLEAR_WORDS_SCRIPT, keys, ["0"])).toBe("null");
    expect(redisCli(port, ["GET", keys[3]])).toBe("1");
  });

  test("keeps large slot lists within Lua argument limits", () => {
    const batch = ["large:matrix", "large:slots", "large:words"];
    redisCli(port, ["SET", batch[0], matrix]);
    redisCli(port, [
      "SET",
      batch[1],
      JSON.stringify(
        Array.from({ length: 9000 }, (_, i) => ({ id: String(i) }))
      ),
    ]);
    expect(evalScript(port, dir, READ_COMPLETION_SCRIPT, batch, [])).toBe("0");
    redisCli(port, ["HSET", batch[2], "8999", "DOOM"]);
    expect(evalScript(port, dir, READ_COMPLETION_SCRIPT, batch, [])).toBe("1");
  });

  test("counts only entered current slots against the declared matrix cells", () => {
    const legacy = (total: number) =>
      JSON.stringify({
        grid: { D: { 4: total, 5: 9 }, X: { 4: 9 } },
        lengths: [4],
        letters: ["D"],
      });
    const batch: string[] = [];
    function add(name: string, definition: string, word: string) {
      batch.push(name, prefixesKey, `${name}:words`);
      redisCli(port, ["SET", name, definition]);
      redisCli(port, [
        "HSET",
        `${name}:words`,
        "DON-0",
        "DONUT",
        "DOO-0",
        word,
        "OLD-0",
        "DOOR",
      ]);
    }
    const prefixesKey = "calendar:prefixes";
    redisCli(port, ["SET", prefixesKey, prefixes]);
    add("legacy", legacy(2), " DOOM ");
    add("blank", legacy(2), " \t\n\u00a0\u2003\u2028\ufeff");
    add("short", legacy(3), "DOOM");
    add("empty", legacy(0), "DOOM");
    add("extra", matrix, "DOOM");
    batch.push(
      "missing",
      prefixesKey,
      "legacy:words",
      "legacy",
      "missing",
      "legacy:words"
    );
    expect(evalScript(port, dir, READ_COMPLETION_SCRIPT, batch, [])).toBe(
      "1\n0\n0\n0\n1\n0\n0"
    );
  });

  test("keeps two same-generation slot writes and rejects a write from before a clear", () => {
    redisCli(port, ["FLUSHDB"]);
    expect(
      JSON.parse(
        evalScript(port, dir, SAVE_PUZZLE_SCRIPT, keys, [
          matrix,
          prefixes,
          "",
          "2024-01-01",
          "",
        ])
      )
    ).toEqual({ generation: 1, words: {} });
    expect(snapshot(SET_WORD_SCRIPT, ["1", "DON-0", "DONUT"])).toEqual(
      snapshot()
    );
    expect(snapshot(SET_WORD_SCRIPT, ["1", "DOO-0", "DOOM"])).toEqual(
      snapshot()
    );
    expect(redisCli(port, ["HGET", keys[2], "DON-0"])).toBe("DONUT");
    expect(redisCli(port, ["HGET", keys[2], "DOO-0"])).toBe("DOOM");

    expect(snapshot(CLEAR_WORDS_SCRIPT, ["1"])).toEqual(snapshot());
    expect(
      evalScript(port, dir, SET_WORD_SCRIPT, keys, ["1", "DON-0", "DONUT"])
    ).toBe("0");
    expect(redisCli(port, ["HGET", keys[2], "DON-0"])).toBe("");
    expect(snapshot(SET_WORD_SCRIPT, ["2", "DON-0", "DONUT"])).toEqual(
      snapshot()
    );
    expect(redisCli(port, ["HGET", keys[2], "DON-0"])).toBe("DONUT");
  });

  test("does not recreate entered words after the puzzle is deleted", () => {
    redisCli(port, ["FLUSHDB"]);
    evalScript(port, dir, SAVE_PUZZLE_SCRIPT, keys, [
      matrix,
      prefixes,
      "",
      "2024-01-01",
      "",
    ]);
    evalScript(port, dir, SET_WORD_SCRIPT, keys, ["1", "DON-0", "DONUT"]);
    expect(
      evalScript(port, dir, DELETE_PUZZLE_SCRIPT, keys, ["2024-01-01"])
    ).toBe("1");
    expect(
      evalScript(port, dir, SET_WORD_SCRIPT, keys, ["0", "DON-0", "DONUT"])
    ).toBe("0");
    expect(redisCli(port, ["EXISTS", keys[0]])).toBe("0");
    expect(redisCli(port, ["EXISTS", keys[2]])).toBe("0");
    expect(redisCli(port, ["GET", keys[3]])).toBe("1");
    expect(redisCli(port, ["SISMEMBER", keys[4], "2024-01-01"])).toBe("0");

    expect(
      JSON.parse(
        evalScript(port, dir, SAVE_PUZZLE_SCRIPT, keys, [
          matrix,
          prefixes,
          "",
          "2024-01-01",
          "",
        ])
      )
    ).toEqual({ generation: 2, words: {} });
    expect(redisCli(port, ["GET", keys[3]])).toBe("2");
    expect(
      evalScript(port, dir, SET_WORD_SCRIPT, keys, ["1", "DON-0", "DONUT"])
    ).toBe("0");
    expect(snapshot(SET_WORD_SCRIPT, ["2", "DON-0", "DONUT"])).toEqual(
      snapshot()
    );
  });

  test("keeps a word on a slot the new definition still has and deletes the rest", () => {
    redisCli(port, ["FLUSHDB"]);
    evalScript(port, dir, SAVE_PUZZLE_SCRIPT, keys, [
      matrix,
      prefixes,
      "",
      "2024-01-01",
      "",
    ]);
    evalScript(port, dir, SET_WORD_SCRIPT, keys, ["1", "DON-0", "DONUT"]);
    evalScript(port, dir, SET_WORD_SCRIPT, keys, ["1", "DOO-0", "DOOM"]);
    const kept = JSON.stringify([{ id: "DON-0", prefix: "DON", word: null }]);
    expect(
      JSON.parse(
        evalScript(port, dir, SAVE_PUZZLE_SCRIPT, keys, [
          matrix,
          kept,
          "DOO-0",
          "2024-01-01",
          "",
        ])
      )
    ).toEqual({ generation: 2, words: { "DON-0": "DONUT" } });
    expect(redisCli(port, ["HGET", keys[2], "DON-0"])).toBe("DONUT");
    expect(redisCli(port, ["HGET", keys[2], "DOO-0"])).toBe("");
  });

  test("reads words and generation from the same moment", () => {
    redisCli(port, ["FLUSHDB"]);
    evalScript(port, dir, SAVE_PUZZLE_SCRIPT, keys, [
      matrix,
      prefixes,
      "",
      "2024-01-01",
      "",
    ]);
    evalScript(port, dir, SET_WORD_SCRIPT, keys, ["1", "DON-0", "DONUT"]);
    const before = JSON.parse(
      evalScript(port, dir, READ_PUZZLE_SCRIPT, keys, [])
    );
    expect(before.words["DON-0"]).toBe("DONUT");
    expect(before.generation).toBe("1");

    evalScript(port, dir, CLEAR_WORDS_SCRIPT, keys, ["1"]);
    const after = JSON.parse(
      evalScript(port, dir, READ_PUZZLE_SCRIPT, keys, [])
    );
    expect(after.words["DON-0"]).toBeUndefined();
    expect(after.generation).toBe("2");
  });
});
