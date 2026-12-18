import { expect, it } from "vitest";
import { filterCollections, pickerCollections, restoreSelection } from "./pickerCollections";

const human = { name: "Human", scientificName: "Homo sapiens", assemblies: ["hg38", "hg19"], logoUrl: "", color: "white" };
const dog = { name: "Dog", scientificName: "Canis lupus familiaris", assemblies: ["canFam6"], logoUrl: "", color: "white" };
const hubs = { default: [human], "t2t-pedigree": [human], mammals: [dog] };
const labels = { default: "Tree of Life", "t2t-pedigree": "T2T Pedigree", mammals: "Mammals" };
const collections = pickerCollections(hubs, labels, { default: [dog], Mammals: [human], Mine: [dog] }, [dog]);

it("keeps personal collections separate when their names collide with a hub ID or label", () => {
  expect(collections.map(group => [group.key, group.label])).toEqual([
    ["CUSTOM_GENOMES", "CUSTOM GENOMES"],
    ["default", "Tree of Life"],
    ["t2t-pedigree", "T2T Pedigree"],
    ["mammals", "Mammals"],
    ["local:default", "default"],
    ["local:Mammals", "Mammals (personal)"],
    ["local:Mine", "Mine"],
  ]);
  expect(restoreSelection(collections, ["local:default", "default"], "default")).toEqual(
    new Set(["local:default", "default"]),
  );
});

it("maps old selections, deduplicates keys and respects the configured default", () => {
  expect(restoreSelection(collections, ["Tree_of_Life", "Pedigree_T2T", "default", "Mine", "gone"], "default"))
    .toEqual(new Set(["default", "t2t-pedigree", "local:Mine"]));
  expect(restoreSelection(collections, ["gone", "local:deleted"], "mammals")).toEqual(new Set(["mammals"]));
  expect(restoreSelection(collections, ["Tree_of_Life"], "mammals")).toEqual(new Set(["mammals"]));
  const old = pickerCollections({ Tree_of_Life: [human], Pedigree_T2T: [human] }, undefined, {}, []);
  expect(restoreSelection(old, ["t2t-pedigree"], "Tree_of_Life")).toEqual(new Set(["Pedigree_T2T"]));
  expect(old[0].label).toBe("Tree of Life");
});

it("searches across hubs by common or scientific name and restores the selected groups on clear", () => {
  const selected = new Set(["default"]);
  for (const term of ["DOG", "  canis lupus ", "canFam6"]) {
    expect(filterCollections(collections, selected, term).map(group => group.key)).toEqual(["mammals"]);
  }
  expect(filterCollections(collections, selected, "hg38").map(group => group.key)).toEqual(["default", "t2t-pedigree"]);
  expect(filterCollections(collections, selected, "   ").map(group => group.key)).toEqual(["default"]);
  expect(filterCollections(collections, new Set(["local:Mine"]), "dog").map(group => group.key))
    .toEqual(["mammals", "local:Mine"]);
});

it("finds distant assemblies and narrows a long species list without changing the source", () => {
  const assemblies = Array.from({ length: 5000 }, (_, i) => "GCA_" + i + ".1");
  const group = pickerCollections({ large: [{ ...dog, assemblies }] }, undefined, {}, []);
  const match = filterCollections(group, new Set(["large"]), "gca_4999.1");
  expect(match[0].genomes[0].assemblies).toEqual(["GCA_4999.1"]);
  expect(group[0].genomes[0].assemblies).toHaveLength(5000);
});
