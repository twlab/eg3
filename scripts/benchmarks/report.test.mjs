import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { csv, rawCsv, schedule, summarize } from "./report.mjs";

test("each FASTA size appears first twice and the index is supplied first in half the pairs", () => {
  const cases = schedule(true);
  assert.equal(cases.length, 54);
  for (const bases of [1e6, 1e8, 3e9]) {
    const paired = cases.filter(c => c.bases === bases && c.mode !== "genes");
    assert.deepEqual(paired.map(c => c.round), [1,1,2,2,3,3,4,4,5,5,6,6]);
    assert.deepEqual(paired.map(c => c.mode), Array(3).fill(["scan", "index", "index", "scan"]).flat());
    assert.equal(paired.filter(c => (c.trial - 1) % 9 < 3).length, 4);
  }
  assert.ok(cases.filter(c => c.mode === "genes").every(c => c.bases === 1e8));
});

function fixture(paper) {
  return schedule(paper).map(c => ({
    ...c, ...(c.mode === "genes" ? { build: 25, suggest: 152, isoforms: 10 } :
      { prep: [1, 5, 0, 100, 4, 9][c.round - 1], open: 10, fetch: 20 }),
  }));
}

test("report keeps all rounds, distinguishes zero from missing and uses the middle pair", () => {
  const rows = summarize(fixture(true), true);
  assert.equal(rows.length, 27);
  assert.deepEqual(rows[0], {
    mode: "scan", bases: 1e6, genes: 0, stage: "prep", n: 6, median_ms: 4.5, min_ms: 0, max_ms: 100,
  });
  assert.equal(summarize(fixture(false), false)[0].median_ms, 1);
});

test("incomplete, reordered, mixed or invalid trials cannot yield a report", () => {
  const [a, b, c] = fixture(false);
  for (const trials of [[a, b], [b, a, c], [a, a, c], [a, b, { ...c, prep: 1 }]]) {
    assert.throws(() => summarize(trials, false));
  }
  for (const prep of [undefined, null, -1, NaN, Infinity]) {
    assert.throws(() => summarize([{ ...a, prep }, b, c], false));
  }
});

test("published medians and ranges follow exactly from the complete trial log", () => {
  const read = name => readFileSync(new URL("./results/" + name, import.meta.url), "utf8").replaceAll("\r\n", "\n");
  const raw = read("trials.csv");
  const [header, ...lines] = raw.trimEnd().split("\n");
  const fields = header.split(",");
  const records = lines.map(line => {
    const record = {};
    line.split(",").forEach((v, i) => {
      if (v !== "") record[fields[i]] = fields[i] === "mode" ? v : Number(v);
    });
    return record;
  });
  assert.equal(rawCsv(records), raw);
  const rows = summarize(records, true);
  assert.equal(csv(rows, Object.keys(rows[0])), read("summary.csv"));
  assert.equal(JSON.parse(read("environment.json")).trials, records.length);
});
