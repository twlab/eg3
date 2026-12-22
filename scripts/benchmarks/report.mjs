import assert from "node:assert/strict";

const stages = {
  scan: ["prep", "open", "fetch"],
  index: ["prep", "open", "fetch"],
  genes: ["build", "suggest", "isoforms"],
};

export function schedule(paper) {
  const sizes = paper ? [1e6, 1e8, 3e9] : [1e6];
  const counts = paper ? [100, 5000, 50000] : [100];
  const rounds = paper ? 6 : 1;
  const cases = [];
  for (let round = 1; round <= rounds; round++) {
    // Rotate the three size blocks. Counterbalance the order of the FASTA
    // pair at each size and run annotations before or after each pair.
    for (let offset = 0; offset < sizes.length; offset++) {
      const i = (offset + round - 1) % sizes.length;
      const block = [
        { mode: "scan", bases: sizes[i], genes: 0 },
        { mode: "index", bases: sizes[i], genes: 0 },
        { mode: "genes", bases: paper ? 1e8 : 1e6, genes: counts[i] },
      ];
      if (round % 2 === 0) block.reverse();
      for (const item of block) cases.push({ trial: cases.length + 1, round, ...item });
    }
  }
  return cases;
}

export function csv(records, columns) {
  // These records contain only fixed keys, mode identifiers and numbers.
  return [columns.join(","), ...records.map(r => columns.map(k => r[k]).join(","))].join("\n") + "\n";
}

export function summarize(records, paper) {
  const cases = schedule(paper);
  assert.equal(records.length, cases.length, "Incomplete run");
  const groups = new Map();
  records.forEach((r, i) => {
    const { trial, round, mode, bases, genes, ...times } = r;
    assert.deepEqual({ trial, round, mode, bases, genes }, cases[i]);
    assert.deepEqual(Object.keys(times).sort(), [...stages[mode]].sort());
    for (const stage of stages[mode]) {
      assert.ok(Number.isFinite(times[stage]) && times[stage] >= 0);
      const key = [mode, bases, genes, stage].join("/");
      if (!groups.has(key)) groups.set(key, { mode, bases, genes, stage, values: [] });
      groups.get(key).values.push(times[stage]);
    }
  });
  return [...groups.values()].map(({ values, ...group }) => {
    values.sort((a, b) => a - b);
    const n = values.length;
    const middle = (values[Math.floor((n - 1) / 2)] + values[Math.floor(n / 2)]) / 2;
    return { ...group, n, median_ms: Number(middle.toFixed(4)), min_ms: values[0], max_ms: values[n - 1] };
  });
}

export function rawCsv(records) {
  const columns = ["trial", "round", "mode", "bases", "genes", "prep", "open", "fetch", "build", "suggest", "isoforms"];
  return csv(records, columns);
}
