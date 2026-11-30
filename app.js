"use strict";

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

// ---- weak-spots memory ----
function recordResult(strand, correct) {
  const w = JSON.parse(localStorage.getItem("weakspots") || "{}");
  w[strand] = w[strand] || { wrong: 0, total: 0 };
  w[strand].total++; if (!correct) w[strand].wrong++;
  localStorage.setItem("weakspots", JSON.stringify(w));
}
function renderWeak() {
  const w = JSON.parse(localStorage.getItem("weakspots") || "{}");
  const rows = Object.entries(w)
    .filter(([, v]) => v.wrong > 0)
    .sort((a, b) => b[1].wrong / b[1].total - a[1].wrong / a[1].total);
  if (!rows.length) { $("weakCard").hidden = true; return; }
  $("weakList").innerHTML = rows
    .map(([s, v]) => `<li>${STRAND_NAMES[s] || s}: missed ${v.wrong} of ${v.total}</li>`).join("");
  $("weakCard").hidden = false;
}

// ---- start modes ----
function startDrill() {
  const strand = $("strand").value;
  let pool = strand === "mixed" ? BANK.slice() : BANK.filter((q) => q.strand === strand);
  pool = shuffle(pool).slice(0, 15);
  state = { mode: "drill", queue: pool, i: 0, score: 0, wrong: [] };
  show("quiz"); $("timer").hidden = true; renderQuestion();
}
function startSim() {
  state = { mode: "sim", queue: [], i: 0, score: 0, wrong: [], tier: 5, up: 0, down: 0, used: new Set() };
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
  clearTimer();
  const correct = isCorrect(q, given);
  if (correct) state.score++; else state.wrong.push({ q, given });
  recordResult(q.strand, correct);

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
      d.innerHTML = `<p class="q">${q.prompt}</p>` +
        `<p>You answered: ${esc(gave)}</p>` +
        `<p class="a">Answer: ${q.answer}</p>` +
        `<p>${q.explanation}</p>`;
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
function quit() { clearTimer(); show("home"); renderWeak(); }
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
  renderWeak();
  if ("serviceWorker" in navigator) navigator.serviceWorker.register("service-worker.js").catch(() => {});
}
boot();
