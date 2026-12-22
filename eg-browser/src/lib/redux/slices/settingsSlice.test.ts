import { expect, it } from "vitest";
import { settingsSlice, removeAssembliesFromAllCollections, renameAssemblyInCollections } from "./settingsSlice";

it("keeps site shortcuts when deleting a local assembly with the same ID", () => {
  const human = { name: "Human", logoUrl: "", color: "white", assemblies: ["hg38", "hg19"] };
  const local = { ...human, name: "hg38", assemblies: ["hg38"] };
  const before = {
    ...settingsSlice.getInitialState(),
    customCollections: { mixed: [human, local], site: [human], local: [local] },
  };
  const after = settingsSlice.reducer(before, removeAssembliesFromAllCollections([{ id: "hg38", name: "hg38" }]));
  expect(after.customCollections).toEqual({ mixed: [human], site: [human], local: [] });
});

it("moves only the renamed assembly across personal collections and preserves site shortcuts", () => {
  const human = { name: "Human", logoUrl: "human.png", color: "teal", assemblies: ["hg38", "hg19"] };
  const old = { name: "Uploaded", logoUrl: "", color: "white", assemblies: ["hg38"] };
  const group = { ...old, assemblies: ["hg38", "other"] };
  const target = { ...old, name: "New", assemblies: ["test"] };
  const before = {
    ...settingsSlice.getInitialState(),
    customCollections: { all: [human, old], split: [group], merge: [old, target], site: [human] },
  };
  const after = settingsSlice.reducer(before, renameAssemblyInCollections({
    id: "hg38", previous: "Uploaded", name: "New",
  }));
  const renamed = { ...old, name: "New" };
  expect(after.customCollections).toEqual({
    all: [human, renamed], split: [{ ...group, assemblies: ["other"] }, renamed],
    merge: [{ ...target, assemblies: ["test", "hg38"] }], site: [human],
  });
  const removed = settingsSlice.reducer(after, removeAssembliesFromAllCollections([
    { id: "hg38", name: "Uploaded", displayName: "New" },
  ]));
  expect(removed.customCollections).toEqual({
    all: [human], split: [{ ...group, assemblies: ["other"] }], merge: [target], site: [human],
  });
});
