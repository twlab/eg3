import { expect, it, vi } from "vitest";
import browser, { createSession, restoreLocalFiles } from "../redux/slices/browserSlice";
import { assemblyCopies, assemblyCopyChoice, DNA } from "./copies";
import { MAX_COPY_BYTES, resolveFiles } from "./storage";
import { placeholderKeys, sessionKey } from "./tracks";

vi.mock("wuepgg3-track", () => ({ generateUUID: () => crypto.randomUUID() }));

const file = (name: string) => new File(["x"], name);
const dna = { fasta: file("sample.fa.gz"), index: file("sample.fa.gz.fai"), gzi: file("sample.fa.gz.gzi") };
const genes = [file("genes.gz"), file("genes.gz.tbi"), file("genes.gz.names.tsv.gz")];
const genome = { id: "demo", name: "demo", chromosomes: [{ name: "seq1", length: 100 }], customGenome: true };
const track = {
  id: "import", type: "refbed", name: genes[0].name, label: "My genes", metadata: { genome: genome.id },
  url: "", isSelected: false, fileObj: genes[0], files: genes,
};

// Exercise the size boundary without allocating a large reference.
const sized = (bytes: number): File => Object.defineProperty(file("large"), "size", { value: bytes });

it("counts both BGZF indexes and the derived gene files at the copy limit", () => {
  const reference = { ...dna, fasta: sized(MAX_COPY_BYTES - 5) };
  expect(assemblyCopyChoice(reference, genes)).toEqual({
    dna: true, genes: true, bytes: MAX_COPY_BYTES, excludedDna: false, excludedGenes: false,
  });
  expect(assemblyCopyChoice({ ...dna, fasta: sized(MAX_COPY_BYTES - 4) }, genes)).toEqual({
    dna: false, genes: true, bytes: 3, excludedDna: true, excludedGenes: false,
  });
});

it("counts pasted index text as UTF-8 and excludes oversized annotation files as a group", () => {
  const reference = { fasta: file("sample.fa"), index: "α\t100\t4\t50\t51\n" };
  const tooLarge = [sized(MAX_COPY_BYTES), ...genes.slice(1)];
  expect(assemblyCopyChoice(reference, tooLarge)).toEqual({
    dna: true, genes: false, bytes: 1 + new TextEncoder().encode(reference.index).length,
    excludedDna: false, excludedGenes: true,
  });
  expect(assemblyCopyChoice({ fasta: sized(3 * 1024 ** 3) }, tooLarge)).toEqual({
    dna: false, genes: false, bytes: 0, excludedDna: true, excludedGenes: true,
  });
});

it("keeps remote references and credentials out of local copies", () => {
  const remote = { url: "https://example.org/dna.fa?token=private" };
  expect(assemblyCopyChoice(remote)).toEqual(assemblyCopyChoice());
  const choice = assemblyCopyChoice(remote, genes);
  expect(choice).toEqual({ dna: false, genes: true, bytes: 3, excludedDna: false, excludedGenes: false });
  const { payload } = createSession({ genome, additionalTracks: [track] });
  const groups = assemblyCopies(choice, payload);
  expect(groups.map(group => group.label)).toEqual(["My genes"]);
  expect(JSON.stringify(groups)).not.toContain("private");
});

it("restores pre-dispatch copies using the exact session and row keys after reload", async () => {
  const open = createSession({ genome, additionalTracks: [track] });
  const key = sessionKey(open.payload);
  const [reference, annotation] = assemblyCopies(assemblyCopyChoice(dna, genes), open.payload, dna);
  expect(reference.key).toBe(DNA);
  expect((await resolveFiles(reference)).map(f => f.name)).toEqual([dna.fasta.name, dna.index.name, dna.gzi.name]);

  const state = browser(undefined, open);
  const loaded: typeof state = JSON.parse(JSON.stringify(state));
  const session = loaded.sessions.entities[loaded.currentSession!]!;
  expect(sessionKey(session)).toBe(key);
  expect(placeholderKeys(session)).toEqual([annotation.key]);
  expect(session.tracks[0].id).not.toBe(track.id);
  const groups = [{ key: annotation.key, files: await resolveFiles(annotation) }];
  const other = createSession({ genome, additionalTracks: [track] });
  expect(browser(loaded, restoreLocalFiles({ sessionKey: sessionKey(other.payload), groups }))).toBe(loaded);
  const restored = browser(loaded, restoreLocalFiles({ sessionKey: key, groups }));
  const [row] = restored.sessions.entities[session.id]!.tracks;
  expect(row.fileObj).toBe(genes[0]);
  expect(Array.isArray(row.files) && row.files.map(f => f.name)).toEqual(genes.map(f => f.name));
});

it("refuses a partial save when a selected group is missing or ambiguous", () => {
  const choice = assemblyCopyChoice(dna, genes);
  for (const additionalTracks of [[], [track, track], [{ ...track, files: genes.slice(0, 2) }]]) {
    const { payload } = createSession({ genome, additionalTracks });
    expect(() => assemblyCopies(choice, payload, dna)).toThrow(/gene track/);
  }
  const { payload } = createSession({ genome, additionalTracks: [track] });
  expect(() => assemblyCopies(choice, payload)).toThrow(/FASTA/);
});
