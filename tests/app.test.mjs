// Unit + integration tests for app.js logic. Run: node --test tests/
// Loads the real app.js in a sandbox with browser APIs stubbed; boot() parks on a
// fetch that never resolves, so only the pure logic and the log/storage code run.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

// Values made inside the sandbox have that realm's prototypes; compare as plain data.
const plain = (v) => JSON.parse(JSON.stringify(v));

function loadApp() {
  const store = new Map();
  const ctx = vm.createContext({
    fetch: () => new Promise(() => {}),
    document: {}, navigator: {}, console,
    localStorage: {
      getItem: (k) => (store.has(k) ? store.get(k) : null),
      setItem: (k, v) => store.set(k, String(v)),
      removeItem: (k) => store.delete(k),
    },
  });
  vm.runInContext(readFileSync(new URL("../app.js", import.meta.url), "utf8"), ctx);
  return { ctx, run: (code) => vm.runInContext(code, ctx), store };
}

test("numOf: leading-dot decimals, unicode minus, units, currency", () => {
  const { ctx } = loadApp();
  assert.equal(ctx.numOf(".25"), 0.25);
  assert.equal(ctx.numOf("\u22125"), -5);
  assert.equal(ctx.numOf("60 cubic units"), 60);
  assert.equal(ctx.numOf("$6.75"), 6.75);
  assert.ok(Number.isNaN(ctx.numOf("abc")));
});

test("isCorrect: mc is exact, numeric ignores units, unanswered is wrong", () => {
  const { ctx } = loadApp();
  const mc = { format: "mc", answer: "3/4" };
  assert.equal(ctx.isCorrect(mc, "3/4"), true);
  assert.equal(ctx.isCorrect(mc, "6/8"), false);
  const num = { format: "numeric", answer: "60 cubic units" };
  assert.equal(ctx.isCorrect(num, "60"), true);
  assert.equal(ctx.isCorrect(num, "61"), false);
  assert.equal(ctx.isCorrect({ format: "numeric", answer: "0.25" }, ".25"), true);
  assert.equal(ctx.isCorrect(num, null), false);
});

test("esc: neutralizes HTML", () => {
  const { run } = loadApp();
  assert.equal(run(`esc('<img src=x onerror="y">&')`), "&lt;img src=x onerror=&quot;y&quot;&gt;&amp;");
});

test("csvCell: quotes, formula guard, fractions/ratios kept as text", () => {
  const { ctx } = loadApp();
  assert.equal(ctx.csvCell('say "hi"'), '"say ""hi"""');
  assert.equal(ctx.csvCell("=SUM(A1)"), `"'=SUM(A1)"`);
  assert.equal(ctx.csvCell("3/5"), '"\u200b3/5"');
  assert.equal(ctx.csvCell("1 1/2"), '"\u200b1 1/2"');
  assert.equal(ctx.csvCell("2:3"), '"\u200b2:3"');
  assert.equal(ctx.csvCell("60 cubic units"), '"60 cubic units"');
  assert.equal(ctx.csvCell(null), '""');
});

test("session log: begin -> answers -> end is saved with score, tiers, level", () => {
  const { ctx, run } = loadApp();
  run(`state = { mode: "drill", score: 0, shownAt: Date.now() }`);
  ctx.beginLog("drill", "fractions");
  const q1 = { id: "a", strand: "fractions", tier: 5, prompt: "p1", answer: "1/2" };
  const q2 = { id: "b", strand: "decimals", tier: 4, prompt: "p2", answer: "0.8" };
  run(`state.score = 1`); ctx.logAnswer(q1, "1/2", true);
  ctx.logAnswer(q2, null, false);
  ctx.endLog(false);
  const [s] = run("loadLog()");
  assert.equal(s.mode, "drill");
  assert.equal(s.topic, "fractions");
  assert.equal(s.total, 2);
  assert.equal(s.score, 1);
  assert.equal(s.completed, false);
  assert.ok(s.endedAt);
  assert.deepEqual(plain(s.answers.map((a) => [a.id, a.given, a.correct])), [["a", "1/2", true], ["b", null, false]]);
  ctx.endLog(true); // a second end is a no-op
  assert.equal(run("loadLog()")[0].completed, false);
});

test("session log: each answer is persisted immediately (closing mid-test keeps it)", () => {
  const { ctx, run } = loadApp();
  run(`state = { mode: "sim", score: 0, shownAt: Date.now() }`);
  ctx.beginLog("sim", "mixed");
  ctx.logAnswer({ id: "a", strand: "oa", tier: 5, prompt: "p", answer: "1" }, "1", true);
  const [s] = run("loadLog()"); // read straight from storage, no endLog
  assert.equal(s.answers.length, 1);
  assert.equal(s.endedAt, null);
});

test("session log: keeps only the newest LOG_MAX sessions", () => {
  const { ctx, run } = loadApp();
  const max = run("LOG_MAX");
  for (let i = 0; i < max + 5; i++) ctx.saveSession({ id: "s" + i, answers: [] });
  const all = run("loadLog()");
  assert.equal(all.length, max);
  assert.equal(all[0].id, "s5");
});

test("tally: groups by field and computes percent", () => {
  const { ctx } = loadApp();
  const sessions = [{ answers: [
    { strand: "fractions", tier: 5, correct: true }, { strand: "fractions", tier: 5, correct: false },
    { strand: "decimals", tier: 4, correct: true },
  ] }];
  const byStrand = Object.fromEntries(ctx.tally(sessions, "strand").map((t) => [t.key, [t.right, t.total, t.pct]]));
  assert.deepEqual(byStrand, { fractions: [1, 2, 50], decimals: [1, 1, 100] });
});

test("loadLog survives corrupted storage", () => {
  const { run, store } = loadApp();
  store.set("mlu-sessions", "{not json");
  assert.deepEqual(plain(run("loadLog()")), []);
});
