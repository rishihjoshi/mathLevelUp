// Validates questions.json before deploy. Run: node verify.mjs
// Asserts schema integrity AND re-computes every item that carries a `verify`
// arithmetic expression, so a typo in a numeric answer fails the build.
import { readFileSync } from "node:fs";

const STRANDS = ["oa", "fractions", "decimals", "measurement", "geometry", "ratios", "integers", "expressions", "stats"];
const TIERS = [4, 5, 6];
const FORMATS = ["mc", "numeric"];
const SAFE_EXPR = /^[0-9+\-*/(). ]+$/; // digits and arithmetic only — no identifiers

const data = JSON.parse(readFileSync(new URL("./questions.json", import.meta.url)));
const items = data.questions;
const errors = [];
const seen = new Set();

// Pull the first signed number out of an answer string ("$7.85" -> 7.85, "−5°" -> -5).
function numOf(answer) {
  const m = String(answer).replace(/−/g, "-").match(/-?(?:\d+\.?\d*|\.\d+)/);
  return m ? parseFloat(m[0]) : NaN;
}

for (const q of items) {
  const where = q.id || "(missing id)";
  for (const f of ["id", "strand", "tier", "format", "prompt", "answer", "explanation", "pitfall"]) {
    if (q[f] === undefined || q[f] === "") errors.push(`${where}: missing "${f}"`);
  }
  if (seen.has(q.id)) errors.push(`${where}: duplicate id`);
  seen.add(q.id);
  if (!STRANDS.includes(q.strand)) errors.push(`${where}: bad strand "${q.strand}"`);
  if (!TIERS.includes(q.tier)) errors.push(`${where}: bad tier "${q.tier}"`);
  if (!FORMATS.includes(q.format)) errors.push(`${where}: bad format "${q.format}"`);

  if (q.format === "mc") {
    if (!Array.isArray(q.choices) || q.choices.length < 2) {
      errors.push(`${where}: mc needs >=2 choices`);
    } else {
      if (!q.choices.includes(q.answer)) errors.push(`${where}: answer not among choices`);
      if (new Set(q.choices).size !== q.choices.length) errors.push(`${where}: duplicate choices`);
    }
  }

  if (q.verify !== undefined) {
    if (!SAFE_EXPR.test(q.verify)) {
      errors.push(`${where}: unsafe verify expression`);
    } else {
      // eslint-disable-next-line no-new-func
      const computed = Function(`"use strict"; return (${q.verify.replace(/\*\*/g, "**")});`)();
      const stated = numOf(q.answer);
      if (Number.isNaN(stated) || Math.abs(computed - stated) > 1e-9) {
        errors.push(`${where}: verify ${q.verify} = ${computed} but answer says ${q.answer}`);
      }
    }
  }
}

if (errors.length) {
  console.error(`FAIL — ${errors.length} problem(s) in ${items.length} items:`);
  for (const e of errors) console.error("  - " + e);
  process.exit(1);
}
console.log(`OK — ${items.length} items valid (${items.filter((q) => q.verify).length} answer-checked by computation).`);
