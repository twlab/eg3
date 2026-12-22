import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import Chromosome from "wuepgg3-track/src/models/Chromosome";
import ChromosomeInterval from "wuepgg3-track/src/models/ChromosomeInterval";
import Feature from "wuepgg3-track/src/models/Feature";
import FlankingStrategy from "wuepgg3-track/src/models/FlankingStrategy";
import Genome from "wuepgg3-track/src/models/Genome";
import RegionSet from "wuepgg3-track/src/models/RegionSet";
import RegionSetConfig from "./RegionSetConfig";

vi.mock("wuepgg3-track", async () => ({
  FlankingStrategy: (await import("wuepgg3-track/src/models/FlankingStrategy")).default,
}));

const genome = new Genome("example", [new Chromosome("chr1", 10000)]);
function render(count: number, invalidLast = false) {
  const features = Array.from({ length: count }, (_, i) => {
    const start = invalidLast && i === count - 1 ? 0 : i + 10;
    return new Feature("Region " + (i + 1), new ChromosomeInterval("chr1", start, start + 5), "+");
  });
  const set = new RegionSet("Example", features, genome, new FlankingStrategy(FlankingStrategy.SURROUND_START, 5));
  return renderToStaticMarkup(<RegionSetConfig set={set} genome={genome} tabs={[]} />);
}

it.each([12, 50])("keeps the compact editor and all %i rows for small sets", count => {
  const html = render(count);
  expect(html).not.toContain("Next page");
  expect(html.match(/>Delete<\/button>/g)).toHaveLength(count);
  expect(html).toContain("chr1:6-10");
});

it("mounts one page while validating regions beyond that page", () => {
  const html = render(501, true);
  expect(html).toContain("Filter by name or chromosome");
  expect(html).toContain("1–50 of 501");
  expect(html.match(/>Delete<\/button>/g)).toHaveLength(50);
  expect(html).not.toContain("<td>Region 51</td>");
  expect(html).toContain("The window for “Region 501” falls outside the chromosome");
  expect(html).toMatch(/<button[^>]*disabled[^>]*>Save changes<\/button>/);
});
