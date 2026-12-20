import { expect, it, vi } from "vitest";
import { formatDataByType } from "./displayModeComponentMap";

vi.mock("../TrackManager", () => ({}));

it("keeps GTEx bigInteract rows with integer values and uses the score column", () => {
  const fields = ["rs34835356/SLC16A11/Artery_Tibial", "1000", "1", "Artery_Tibial",
    "16711680", "chr17", "7039453", "7039454", "rs34835356", ".",
    "chr17", "7041629", "7043923", "SLC16A11", "-"];
  const row = (changes = {}) => ({ rest: Object.assign([...fields], changes).join("\t") });
  const contacts = formatDataByType([
    row(), row({ 0: ".", 1: "0", 2: "3e-5", 10: "scaffold-3" }),
    row({ 1: "" }), row({ 6: "" }), row({ 7: "bad" }), row({ 12: "5" }),
    row({ 10: "" }), {}, { rest: "too\tshort" },
  ], "biginteract");
  expect(contacts).toHaveLength(2);
  expect(contacts[0]).toMatchObject({
    score: 1000,
    locus1: { chr: "chr17", start: 7039453, end: 7039454 },
    locus2: { chr: "chr17", start: 7041629, end: 7043923 },
  });
  expect(contacts[1]).toMatchObject({ score: 0, locus2: { chr: "scaffold-3" } });
});
