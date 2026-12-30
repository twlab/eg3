import { expect, it } from "vitest";
import type { JsonPath } from "../gbz/subgraph";
import { allele, baseSite, contextAt, exportSite, nativeBases, nativePosition, traceSequence, windowSites } from "./sequence";

const nodes: Record<string, string> = {
  a: "AC", b: "GG", c: "TT", x: "GT", y: "AG", w: "CG", n: "NG", r: "GCCG", z: "GATTG",
};
const view = { start: 10, end: 16 };

function path(steps: string, haplotype = 1, start = 30, sample = "S"): JsonPath {
  const path = steps.split(" ").map(token => ({ id: token[0], is_reverse: token.endsWith("-") }));
  const length = path.reduce((n, step) => n + nodes[step.id].length, 0);
  return {
    sample, haplotype, contig: "ctg", name: sample + "#" + haplotype + "#ctg", path, length,
    is_reference: sample === "ref", interval: { start, end: start + length },
  };
}

function trace(paths: JsonPath[], span = view, ref = "a b c") {
  const graph = { nodes, edges: {}, paths: [path(ref, 1, 10, "ref"), ...paths] };
  return traceSequence(graph, span, "ref#1#ctg", [...new Set(paths.map(p => "S#" + p.haplotype))]);
}

it("separates a reverse insertion from the next base and recovers native bases and coordinates", () => {
  const site = baseSite(12);
  const { rows: [ref, row], changes } = trace([path("c- b- x a-")]);
  expect(changes).toEqual([site - 1]);
  expect(allele(ref, site - 1).kind).toBe("gap");
  const insertion = allele(row, site - 1);
  expect(insertion).toMatchObject({ kind: "insertion", text: "AC", reverse: true });
  expect(nativeBases(insertion)).toBe("GT");
  expect(nativePosition(row, insertion)).toBe("ctg:35–36");
  const after = allele(row, site);
  expect(after.text).toBe("G");
  expect(nativeBases(after)).toBe("C");
  expect(nativePosition(row, after)).toBe("ctg:34");
});

it("distinguishes a deletion from missing coverage and resumes at the next native base", () => {
  const { rows: [, deleted, partial] } = trace([path("a c"), path("a", 2)]);
  for (const bp of [12, 13]) {
    const call = allele(deleted, baseSite(bp));
    expect(call).toEqual({ kind: "deletion", text: "" });
    expect(nativePosition(deleted, call)).toBe("");
    expect(allele(partial, baseSite(bp)).kind).toBe("unmapped");
  }
  expect(nativePosition(deleted, allele(deleted, baseSite(14)))).toBe("ctg:33");
});

it("trims both ends of an unequal replacement and maps its interior as one complete allele", () => {
  const { rows: [, row], changes } = trace([path("a z c")], { start: 10, end: 18 }, "a r c");
  expect(changes).toEqual([baseSite(13)]);
  const calls = [12, 13, 14, 15].map(bp => allele(row, baseSite(bp)));
  expect(calls.map(c => c.text)).toEqual(["G", "ATT", "ATT", "G"]);
  expect(calls.map(c => nativePosition(row, c))).toEqual(["ctg:33", "ctg:34–36", "ctg:34–36", "ctg:37"]);
  const clipped = trace([path("a z c")], { start: 14, end: 15 }, "a r c");
  expect(clipped.changes).toEqual([baseSite(14)]);
  expect(clipped.rows[1].lane.partial).toBe(true);
  expect(allele(clipped.rows[1], baseSite(14))).toEqual(calls[1]);
});

it("keeps repeated passes of a partial walk in distinct native intervals", () => {
  const { rows } = trace([path("a b a b")]);
  expect(rows.map(row => nativePosition(row, allele(row, baseSite(11))))).toEqual(["ctg:12", "ctg:32", "ctg:36"]);
  expect(rows.map(row => allele(row, baseSite(14)).kind)).toEqual(["match", "unmapped", "unmapped"]);
});

it("recognizes a CpG loss on a reversed walk and a gain on a forward walk", () => {
  const site = baseSite(12);
  const loss = trace([path("c- y- a-")]);
  expect(loss.cpg).toEqual([site]);
  expect(contextAt(loss.rows, site, view)).toEqual({ left: 11, pairs: ["CG", "CA"], changed: true });
  const gain = trace([path("a b c")], view, "a y c");
  expect(gain.cpg).toEqual([site]);
  expect(contextAt(gain.rows, site, view)).toEqual({ left: 11, pairs: ["CA", "CG"], changed: true });
  expect(trace([path("c- y- a-")], { start: 12, end: 16 }).cpg).toEqual([]);
});

it("counts a single substitution shifting a CpG by one base as one changed site", () => {
  const { rows, cpg } = trace([path("a w c")]); // CGG → CCG
  expect(cpg).toEqual([baseSite(12)]);
  expect(contextAt(rows, baseSite(11), view)?.pairs).toEqual(["CG", "CC"]);
  expect(contextAt(rows, baseSite(13), view)?.pairs).toEqual(["GG", "CG"]);
});

it("does not call a CpG loss across an insertion, deletion, inversion, missing or unknown base", () => {
  const site = baseSite(12);
  const { rows, cpg } = trace(["a x b c", "a c", "a b- c", "a", "a n c"].map((s, i) => path(s, i + 1)));
  expect(cpg).toEqual([]);
  expect(contextAt(rows, site - 1, view)).toBeUndefined();
  expect(contextAt(rows, site, view)).toEqual({
    left: 11, pairs: ["CG", undefined, undefined, undefined, undefined, undefined], changed: false,
  });
  expect(trace([path("a b c")], view, "a n c").cpg).toEqual([]);
});

it("keeps densely packed insertions selectable at either end of the view", () => {
  const insertions = Array.from({ length: 28 }, (_, i) => 2 * i);
  for (const site of [0, 1, 17, 26, 54, 55]) {
    const columns = windowSites({ start: 0, end: 28 }, site, insertions);
    expect(columns).toHaveLength(21);
    expect(columns).toContain(site);
  }
});

it("exports loaded native evidence and strand without turning a missing site into zero", () => {
  const { rows } = trace([path("a b c"), path("a y c", 2)]);
  rows[2].lane.label = "=bad\tformula";
  const call = { c: 31, value: 0, url: "https://example.org/ont.bw" };
  function records(value: number | null) {
    return exportSite(rows, view, baseSite(12), "hash", { 1: { ...call, value }, 2: call })
      .trimEnd().split("\n").map(row => row.split("\t"));
  }
  const tsv = records(0);
  expect(tsv[2].slice(-5)).toEqual(["12", "CG", "32", "0", call.url]);
  expect(tsv[3][5]).toBe("'=bad formula");
  expect(tsv[3]).not.toContain(call.url);
  expect(records(null)[2].slice(-2)).toEqual(["no data", call.url]);
});
