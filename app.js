"use strict";

const APP_VERSION = "1.1.0"; // bump together with CACHE in service-worker.js on each release

const SIM_LEN = 22;        // questions in a test run
const SIM_SECONDS = 180;   // 3 min per question, matches IXL benchmark cap
const STRAND_NAMES = {
  oa: "Operations & Number Sense", fractions: "Fractions", decimals: "Decimals",
  measurement: "Measurement", geometry: "Geometry", ratios: "Ratios & Percent",
  integers: "Negative Numbers", expressions: "Expressions & Equations", stats: "Data & Statistics",
};

let BANK = [];
let state = null; // { mode, queue, i, score, wrong:[], tier, up, down, timerId }

const $ = (id) => document.getElementById(id);
const show = (id) => {
  document.querySelectorAll(".screen").forEach((s) => s.classList.remove("active"));
  $(id).classList.add("active");
};
const shuffle = (a) => { for (let i = a.length - 1; i > 0; i--) { const j = (Math.random() * (i + 1)) | 0; [a[i], a[j]] = [a[j], a[i]]; } return a; };

// Extract the first signed number from an answer/input ("$7.85" -> 7.85, "−5°" -> -5).
// Accepts a leading-dot decimal (".25" -> 0.25) so kids who omit the 0 still grade correctly.
function numOf(s) {
  const m = String(s).replace(/−/g, "-").match(/-?(?:\d+\.?\d*|\.\d+)/);
  return m ? parseFloat(m[0]) : NaN;
}
// Escape user-supplied text before it goes into innerHTML (the typed answer is free text).
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
function isCorrect(q, given) {
  if (given == null) return false;
  if (q.format === "mc") return given === q.answer;
  const a = numOf(q.answer), g = numOf(given);
  if (!Number.isNaN(a) && !Number.isNaN(g)) return Math.abs(a - g) < 1e-9;
  return String(given).trim().toLowerCase() === String(q.answer).trim().toLowerCase();
}

// ---- session log: every practice/test is recorded, answer by answer ----
const LOG_KEY = "mlu-sessions";
const LOG_MAX = 200; // ponytail: localStorage holds ~5MB; oldest sessions drop off past this cap
const TIER_NAMES = { 4: "Grade 4 review", 5: "Grade 5 core", 6: "Grade 6 stretch" };
const loadLog = () => { try { return JSON.parse(localStorage.getItem(LOG_KEY) || "[]"); } catch { return []; } };
function saveSession(s) {
  const all = loadLog().filter((x) => x.id !== s.id);
  all.push(s);
  localStorage.setItem(LOG_KEY, JSON.stringify(all.slice(-LOG_MAX)));
}
function beginLog(mode, topic) {
  state.log = {
    id: Date.now().toString(36), mode, topic, version: APP_VERSION,
    startedAt: new Date().toISOString(), endedAt: null, completed: false,
    score: 0, total: 0, level: null, answers: [],
  };
  saveSession(state.log);
}
function logAnswer(q, given, correct) {
  const L = state.log; if (!L) return;
  L.answers.push({
    id: q.id, strand: q.strand, tier: q.tier, prompt: q.prompt,
    given: given == null ? null : String(given), answer: q.answer, correct,
    secs: Math.round((Date.now() - state.shownAt) / 1000),
  });
  L.score = state.score; L.total = L.answers.length;
  saveSession(L); // saved per answer, so closing the app mid-test keeps what was done
}
function endLog(completed) {
  const L = state && state.log; if (!L || L.endedAt) return;
  L.endedAt = new Date().toISOString(); L.completed = completed;
  if (state.mode === "sim" && completed) L.level = estimateLevel();
  saveSession(L);
}
// Tally right/total across every logged answer, grouped by an answer field (strand or tier).
function tally(sessions, field) {
  const m = {};
  sessions.forEach((s) => s.answers.forEach((a) => {
    const k = a[field]; m[k] = m[k] || { right: 0, total: 0 };
    m[k].total++; if (a.correct) m[k].right++;
  }));
  return Object.entries(m).map(([k, v]) => ({ key: k, ...v, pct: Math.round((100 * v.right) / v.total) }));
}
const band = (pct) => (pct < 60 ? ["low", "Needs practice"] : pct < 80 ? ["mid", "Getting there"] : ["high", "Strong"]);

function renderWeak() {
  const sessions = loadLog();
  const answered = sessions.reduce((n, s) => n + s.answers.length, 0);
  if (!answered) {
    $("progressSummary").textContent = "No sessions yet. Start a practice or test and every answer is logged here.";
    $("weakList").innerHTML = "";
    return;
  }
  const right = sessions.reduce((n, s) => n + s.answers.filter((a) => a.correct).length, 0);
  $("progressSummary").textContent =
    `${sessions.length} session${sessions.length === 1 ? "" : "s"} · ${answered} answers · ${Math.round((100 * right) / answered)}% correct`;
  const weak = tally(sessions, "strand").filter((t) => t.pct < 80).sort((a, b) => a.pct - b.pct).slice(0, 3);
  $("weakList").innerHTML = weak
    .map((t) => `<li>${esc(STRAND_NAMES[t.key] || t.key)}: ${t.pct}% (${t.right}/${t.total})</li>`).join("");
}

// ---- progress screen ----
function meterRow(label, t, strand) {
  const [cls, word] = band(t.pct);
  return `<div class="trow">
    <div class="trow-head"><span>${esc(label)}</span><span>${t.pct}% · ${t.right}/${t.total} · ${word}</span></div>
    <div class="meter"><div class="meter-fill ${cls}" style="width:${t.pct}%"></div></div>
    ${strand ? `<button class="btn-ghost practice-btn" data-strand="${esc(strand)}">Practice ${esc(label)}</button>` : ""}
  </div>`;
}
function renderHistory() {
  const sessions = loadLog();
  const answered = sessions.reduce((n, s) => n + s.answers.length, 0);
  const empty = "<p class=\"sub\">Nothing logged yet.</p>";
  if (!answered) {
    $("histSummary").textContent = "No sessions yet. Every practice and test you start is recorded here.";
    $("histTopics").innerHTML = $("histTiers").innerHTML = $("histSessions").innerHTML = empty;
    return;
  }
  const right = sessions.reduce((n, s) => n + s.answers.filter((a) => a.correct).length, 0);
  $("histSummary").textContent =
    `${sessions.length} sessions · ${answered} answers · ${Math.round((100 * right) / answered)}% correct overall`;

  $("histTopics").innerHTML = tally(sessions, "strand").sort((a, b) => a.pct - b.pct)
    .map((t) => meterRow(STRAND_NAMES[t.key] || t.key, t, t.key)).join("");
  $("histTiers").innerHTML = tally(sessions, "tier").sort((a, b) => a.key - b.key)
    .map((t) => meterRow(TIER_NAMES[t.key] || "Tier " + t.key, t)).join("");

  const fmt = (iso) => new Date(iso).toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
  $("histSessions").innerHTML = sessions.slice().reverse().slice(0, 20).map((s) => {
    const missed = s.answers.filter((a) => !a.correct);
    const mins = s.endedAt ? Math.max(1, Math.round((new Date(s.endedAt) - new Date(s.startedAt)) / 60000)) : null;
    const topic = s.topic === "mixed" ? "Mixed" : STRAND_NAMES[s.topic] || s.topic;
    return `<details class="srow">
      <summary><span>${fmt(s.startedAt)} · ${s.mode === "sim" ? "Test" : "Practice"} · ${esc(topic)}${s.completed ? "" : " · <em>not finished</em>"}</span><b>${s.score}/${s.total}</b></summary>
      <p class="sub">${s.level ? `Estimated level ≈ ${s.level} · ` : ""}${mins ? mins + " min" : "in progress / closed early"}</p>
      ${!s.answers.length ? "<p>No questions answered.</p>"
        : missed.length ? `<ul>${missed.map((a) => `<li>${esc(a.prompt)}<br><span class="sub">You: ${esc(a.given == null ? "(time ran out)" : a.given)} · Answer: ${esc(a.answer)}</span></li>`).join("")}</ul>`
        : "<p>All correct!</p>"}
    </details>`;
  }).join("");
}

// ---- log export (CSV opens in Excel / Google Sheets) ----
function csvCell(v) {
  let s = v == null ? "" : String(v);
  if (/^[=+@\t\r]/.test(s)) s = "'" + s; // stop spreadsheet formula injection from typed answers
  // Excel/Sheets turn "3/5", "1 1/2", "2:3" into dates/times; a zero-width prefix keeps them as text
  else if (/^-?\d+(\s+\d+)?\/\d+$|^\d+:\d+$/.test(s)) s = "\u200b" + s;
  return `"${s.replace(/"/g, '""')}"`;
}
function exportCsv() {
  const head = ["session", "started", "mode", "session_topic", "app_version", "question_id", "topic", "grade_tier",
    "question", "her_answer", "correct_answer", "correct", "seconds", "session_score", "estimated_level"];
  const rows = [head];
  loadLog().forEach((s) => s.answers.forEach((a) => rows.push([
    s.id, s.startedAt, s.mode === "sim" ? "test" : "practice", s.topic, s.version, a.id,
    STRAND_NAMES[a.strand] || a.strand, a.tier, a.prompt, a.given, a.answer, a.correct ? "yes" : "no",
    a.secs, `${s.score} of ${s.total}`, s.level || "",
  ])));
  const blob = new Blob(["\ufeff" + rows.map((r) => r.map(csvCell).join(",")).join("\r\n")], { type: "text/csv" });
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = `mathlevelup-log-${new Date().toISOString().slice(0, 10)}.csv`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}
function clearLog() {
  if (!confirm("Delete all saved sessions and answers? This cannot be undone.")) return;
  localStorage.removeItem(LOG_KEY);
  renderHistory(); renderWeak();
}

// ---- start modes ----
function startDrill() {
  const strand = $("strand").value;
  let pool = strand === "mixed" ? BANK.slice() : BANK.filter((q) => q.strand === strand);
  pool = shuffle(pool).slice(0, 15);
  state = { mode: "drill", queue: pool, i: 0, score: 0, wrong: [] };
  beginLog("drill", strand);
  show("quiz"); $("timer").hidden = true; renderQuestion();
}
function startSim() {
  state = { mode: "sim", queue: [], i: 0, score: 0, wrong: [], tier: 5, up: 0, down: 0, used: new Set() };
  beginLog("sim", "mixed");
  state.queue.push(pickSim(5));
  show("quiz"); $("timer").hidden = false; renderQuestion();
}
// Pick an unused question near the target tier.
function pickSim(tier) {
  for (const t of [tier, tier + 1, tier - 1, 5, 6, 4]) {
    const opts = BANK.filter((q) => q.tier === t && !state.used.has(q.id));
    if (opts.length) { const q = opts[(Math.random() * opts.length) | 0]; state.used.add(q.id); return q; }
  }
  return BANK.find((q) => !state.used.has(q.id)) || BANK[0];
}

// ---- render a question ----
function renderQuestion() {
  clearTimer();
  const q = state.queue[state.i];
  state.locked = false; state.shownAt = Date.now();
  const total = state.mode === "sim" ? SIM_LEN : state.queue.length;
  $("progress").textContent = `${state.i + 1} / ${total}`;
  $("progressBar").style.width = `${((state.i) / total) * 100}%`;
  $("tag").textContent = STRAND_NAMES[q.strand] || q.strand;
  $("prompt").textContent = q.prompt;
  $("feedback").hidden = true;

  const choicesEl = $("choices"), entryEl = $("entry");
  choicesEl.innerHTML = ""; choicesEl.hidden = false; entryEl.hidden = true;

  if (q.format === "mc") {
    shuffle(q.choices.slice()).forEach((c) => {
      const b = document.createElement("button");
      b.className = "choice"; b.textContent = c;
      b.onclick = () => answer(q, c);
      choicesEl.appendChild(b);
    });
  } else {
    choicesEl.hidden = true; entryEl.hidden = false;
    const input = $("numInput"); input.value = ""; input.focus();
    $("submitNum").onclick = () => answer(q, input.value);
    input.onkeydown = (e) => { if (e.key === "Enter") answer(q, input.value); };
  }
  if (state.mode === "sim") startTimer(q);
}

// ---- answering ----
function answer(q, given) {
  if (state.locked) return; // one answer per question (blocks double Enter / double tap)
  state.locked = true;
  clearTimer();
  const correct = isCorrect(q, given);
  if (correct) state.score++; else state.wrong.push({ q, given });
  logAnswer(q, given, correct);

  if (state.mode === "drill") {
    showFeedback(q, given, correct);
  } else {
    adaptTier(correct);
    advanceSim();
  }
}
function showFeedback(q, given, correct) {
  if (q.format === "mc") {
    [...$("choices").children].forEach((b) => {
      b.disabled = true;
      if (b.textContent === q.answer) b.classList.add("correct");
      else if (b.textContent === given) b.classList.add("wrong");
    });
  }
  const v = $("verdict");
  v.textContent = correct ? "Correct!" : `Not quite — the answer is ${q.answer}`;
  v.className = "verdict " + (correct ? "right" : "wrong");
  $("explanation").textContent = q.explanation;
  $("pitfall").textContent = "Watch out: " + q.pitfall;
  $("feedback").hidden = false;
  $("next").onclick = () => { state.i++; (state.i >= state.queue.length) ? finish() : renderQuestion(); };
}
function adaptTier(correct) {
  if (correct) { state.up++; state.down = 0; if (state.up >= 3 && state.tier < 6) { state.tier++; state.up = 0; } }
  else { state.down++; state.up = 0; if (state.down >= 2 && state.tier > 4) { state.tier--; state.down = 0; } }
}
function advanceSim() {
  state.i++;
  if (state.i >= SIM_LEN) { finish(); return; }
  state.queue.push(pickSim(state.tier));
  renderQuestion();
}

// ---- sim timer ----
function startTimer(q) {
  let left = SIM_SECONDS;
  const el = $("timer");
  const paint = () => {
    const m = Math.floor(left / 60), s = String(left % 60).padStart(2, "0");
    el.textContent = `${m}:${s}`; el.classList.toggle("low", left <= 30);
  };
  paint();
  state.timerId = setInterval(() => {
    left--; paint();
    if (left <= 0) { clearTimer(); answer(q, null); } // time up = unanswered = wrong
  }, 1000);
}
function clearTimer() { if (state && state.timerId) { clearInterval(state.timerId); state.timerId = null; } }

// ---- finish ----
function finish() {
  clearTimer();
  endLog(true);
  show("results");
  const total = state.mode === "sim" ? SIM_LEN : state.queue.length;
  $("resultTitle").textContent = state.score === total ? "Perfect!" : "Nice work!";
  $("scoreLine").textContent = `You got ${state.score} of ${total} correct.`;

  if (state.mode === "sim") {
    $("estLine").textContent = `Estimated level: about ${estimateLevel()} (rough estimate only, not an official IXL score).`;
    $("estLine").hidden = false;
  } else {
    $("estLine").hidden = true;
  }

  const review = $("review"); review.innerHTML = "";
  if (state.wrong.length) {
    review.innerHTML = "<h2>Review what you missed</h2>";
    state.wrong.forEach(({ q, given }) => {
      const d = document.createElement("div");
      d.className = "item";
      const gave = given == null ? "(ran out of time)" : given;
      d.innerHTML = `<p class="q">${esc(q.prompt)}</p>` +
        `<p>You answered: ${esc(gave)}</p>` +
        `<p class="a">Answer: ${esc(q.answer)}</p>` +
        `<p>${esc(q.explanation)}</p>`;
      review.appendChild(d);
    });
  }
}
// ponytail: naive tier heuristic, not IXL's IRT scoring — labeled approximate in the UI.
function estimateLevel() {
  const answered = [...state.used].map((id) => BANK.find((q) => q.id === id));
  let sum = 0, n = 0;
  answered.forEach((q) => {
    const got = !state.wrong.find((w) => w.q.id === q.id);
    sum += q.tier * 100 + (got ? 40 : -60); n++;
  });
  const lvl = n ? Math.round((sum / n) / 10) * 10 : 500;
  return Math.max(300, Math.min(700, lvl));
}

// ---- boot ----
function quit() { clearTimer(); endLog(false); show("home"); renderWeak(); }
function openHistory() { renderHistory(); show("history"); }
async function boot() {
  const res = await fetch("questions.json");
  BANK = (await res.json()).questions;
  const sel = $("strand");
  sel.innerHTML = `<option value="mixed">Mixed (all topics)</option>` +
    [...new Set(BANK.map((q) => q.strand))]
      .map((s) => `<option value="${s}">${STRAND_NAMES[s] || s}</option>`).join("");
  $("startDrill").onclick = startDrill;
  $("startSim").onclick = startSim;
  $("quit").onclick = quit;
  $("home2").onclick = quit;
  $("openHistory").onclick = openHistory;
  $("histBack").onclick = () => { show("home"); renderWeak(); };
  $("exportCsv").onclick = exportCsv;
  $("clearLog").onclick = clearLog;
  $("histTopics").onclick = (e) => {
    const b = e.target.closest("[data-strand]"); if (!b) return;
    $("strand").value = b.dataset.strand; startDrill();
  };
  renderWeak();
  const vEl = $("appVersion"); if (vEl) vEl.textContent = "v" + APP_VERSION;
  registerSW();
}

// ---- service worker: register + "update available" prompt ----
function registerSW() {
  if (!("serviceWorker" in navigator)) return;
  // Reload only after she taps Refresh. On first install, clients.claim() also fires
  // controllerchange, and reloading then would wipe a quiz she had just started.
  navigator.serviceWorker.addEventListener("controllerchange", () => {
    if (!updateRequested) return;
    updateRequested = false; location.reload();
  });
  navigator.serviceWorker.register("service-worker.js").then((reg) => {
    if (reg.waiting && navigator.serviceWorker.controller) offerUpdate(reg.waiting);
    reg.addEventListener("updatefound", () => {
      const nw = reg.installing; if (!nw) return;
      nw.addEventListener("statechange", () => {
        // a new worker finished installing while an old one still controls the page = update
        if (nw.state === "installed" && navigator.serviceWorker.controller) offerUpdate(nw);
      });
    });
  }).catch(() => {});
}
function offerUpdate(worker) {
  const b = $("updateBanner"); if (!b) return;
  b.hidden = false;
  $("updateReload").onclick = () => {
    b.hidden = true; updateRequested = true; worker.postMessage({ type: "SKIP_WAITING" });
  };
}
let updateRequested = false;
boot();
