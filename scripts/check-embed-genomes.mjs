import assert from "node:assert/strict";
import { unzipSync } from "fflate";
import { serveGenomeHub } from "./serve-genomehub.mjs";

const folder = "https://catalog.example.test/panel/";
const name = "track-001.refbed.gz";
const model = {
  type: "refbed", name, label: "Hosted annotation", url: folder + name,
  indexUrl: folder + name + ".tbi", options: { searchIndex: folder + name + ".names.tsv.gz" },
};

// Exercise both sides of a genome project with identical underlying files.
async function findGene(panel) {
  await panel.getByRole("button", { name: "Find gene" }).click();
  await panel.getByRole("combobox", { name: "Gene symbol or ID" }).fill("DEMO1");
  await panel.getByRole("option", { name: /DEMO1/ }).click();
  const transcripts = panel.locator(".eg-iso-list button strong");
  await transcripts.nth(1).waitFor();
  assert.deepEqual(await transcripts.allTextContents(), ["DEMO_T1", "DEMO_T2"]);
  await transcripts.nth(1).click();
  await panel.locator('input[name="region"][value="ctgA:11-85"]').waitFor();
  await panel.locator("svg text").filter({ hasText: /^DEMO1$/ }).first().waitFor();
}

async function checkLocalExample(context, zip, dna) {
  const page = await context.newPage();
  page.setDefaultTimeout(8000);
  const requests = [];
  const failures = [];
  page.on("pageerror", e => failures.push(e.message));
  await page.route("**/*", route => {
    const { hostname, pathname } = new URL(route.request().url());
    const file = pathname.slice(1);
    requests.push(file);
    if (hostname !== "localhost" || !zip[file]) return route.abort();
    return route.fulfill({
      contentType: file.endsWith(".js") ? "text/javascript" : "text/html",
      body: Buffer.from(zip[file]),
    });
  });
  await page.goto("http://localhost:5111/project.html");
  assert.deepEqual(requests, ["project.html", "embed.js"]);
  await page.locator("input[type=file]").setInputFiles({
    name: "my.eg3.zip", mimeType: "application/zip", buffer: Buffer.from(zip["demo-genes.eg3.zip"]),
  });
  await page.locator("#sequence").filter({ hasText: dna }).waitFor();
  const label = page.locator(".TrackLegend-label").filter({ hasText: "Ruler" });
  assert.ok((await label.boundingBox()).height >= 14, "DNA key must leave room for the ruler label");
  await findGene(page.locator("#viewer"));
  await page.locator("input[type=file]").setInputFiles({
    name: "broken.zip", mimeType: "application/zip", buffer: Buffer.from("broken"),
  });
  await page.locator("#status[data-error]").waitFor();
  await page.locator("#sequence").filter({ hasText: dna }).waitFor();
  assert.deepEqual(requests, ["project.html", "embed.js", "project.js"]);
  assert.deepEqual(failures, []);
  await page.close();
}

export async function checkGenomeEmbeds(page, zip) {
  const archive = zip["demo-genes.eg3.zip"];
  const files = unzipSync(archive);
  const genome = JSON.parse(Buffer.from(files["genome.json"]));
  const dna = Buffer.from(files["reference.fa"]).toString().split(">ctgB")[0]
    .split("\n").slice(1).join("").slice(10, 85);
  await checkLocalExample(page.context(), zip, dna);

  files["assembly.json"] = Buffer.from(JSON.stringify({
    ...genome, id: "hosted", name: "hosted", defaultTracks: [...genome.defaultTracks, model],
    annotationTracks: { Genes: [model] }, publicFasta: { url: folder + "reference.fa" },
  }));
  const { requests, ranges } = await serveGenomeHub(page, folder, files);
  const first = await page.evaluate(({ url, bytes }) => window.openGenomes(url,
    new File([new Uint8Array(bytes)], "local.eg3.zip")), { url: folder + "assembly.json", bytes: [...archive] });
  assert.equal(first, "ATGCG");
  const remote = page.locator("aside");
  // Exact bases on the ruler, including the first and last bases of a locus.
  const letters = remote.locator("svg text").filter({ hasText: /^[ACGT]$/ });
  await letters.nth(4).waitFor();
  assert.equal((await letters.allTextContents()).join(""), first);
  assert.equal(requests.has(name + ".names.tsv.gz"), false);
  await findGene(remote);
  assert.equal(await page.evaluate(() => window.remote.getSequence()), dna);
  assert.equal(await page.evaluate(() => window.localJS.getSequence("ctgB:80-80")), "T");
  await findGene(page.locator("#basic-js"));
  const react = page.locator("#basic-react");
  await findGene(react);
  await page.evaluate(() => window.render("remote"));
  await react.locator(".nav").getByText("hosted", { exact: true }).waitFor();
  await findGene(react);
  assert.ok(ranges.has("reference.fa") && ranges.has(name));
  assert.deepEqual([...requests].sort(), ["assembly.json", name, name + ".tbi", name + ".names.tsv.gz",
    "reference.fa", "reference.fa.fai"].sort());
  await page.evaluate(() => window.closeGenomes());
  await assert.rejects(page.evaluate(() => window.localJS.getSequence()), /destroyed/);
  console.log("Passed isolated local ZIP, hosted assembly, gene/isoform search, indexed DNA and React replacement checks.");
}
