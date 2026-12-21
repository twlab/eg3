import { expect, it } from "vitest";
import { settingsSlice, removeAssembliesFromAllCollections } from "./settingsSlice";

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
