import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { unzipSync } from "fflate";

const folder = "https://catalog.example.test/workshop/";
const id = "workshop.v1";
const label = "Workshop genes";
const button = (page, name) => page.getByRole("button", { name, exact: true });
const json = bytes => JSON.parse(new TextDecoder().decode(bytes));

async function exportHub(page) {
  await button(page, "Add custom genome").click();
  await button(page, "Example FASTA + genes").click();
  await button(page, "Start at DEMO1").click();
  const field = name => page.getByLabel(name, { exact: true });
  await field("Track label").fill(label);
  await button(page, "Save and open").click();
  await button(page, "Tracks").click();
  await button(page, "Save Genome Project").click();
  // Permission for a private project must not carry over to a public export.
  const dna = field("Include local FASTA in the ZIP");
  await dna.check();
  await button(page, "GenomeHub").click();
  assert.equal(await dna.isChecked(), false);
  await field("Hub name").fill("Workshop collection");
  await field("Species").fill("Example species");
  await field("Assembly ID").fill(id);
  const url = field("Public folder URL");
  const save = button(page, "Download GenomeHub ZIP");
  for (const unsafe of ["https://user:pass@catalog.example.test/workshop/", folder + "?token=private"]) {
    await url.fill(unsafe);
    assert.ok(await save.isDisabled());
  }
  await url.fill(folder);

  async function download() {
    const pending = page.waitForEvent("download");
    await save.click();
    const file = await pending;
    assert.equal(file.suggestedFilename(), id + ".genomehub.zip");
    return unzipSync(readFileSync(await file.path()));
  }

  const genes = await download();
  assert.equal(json(genes[id + ".json"]).publicFasta, undefined);
  assert.ok(!Object.keys(genes).some(name => /\.fa(sta)?(\.|$)/i.test(name)));
  const result = page.locator(".eg-hub-result");
  await result.getByText(folder + id + ".json").waitFor();
  await result.getByText(folder + "index.json").waitFor();
  await button(page, "Edit export").click();
  await dna.check();
  const files = await download();
  const [hub] = json(files["index.json"]).hubs;
  assert.equal(hub.label, "Workshop collection");
  assert.equal(hub.species[0].name, "Example species");
  assert.deepEqual(hub.species[0].assemblies, [id]);
  assert.equal(json(files[id + ".json"]).defaultRegion, "ctgA:11-85");
  assert.ok(files["reference.fa"] && files["reference.fa.fai"]);
  return files;
}

// Serve the downloaded bytes unmodified from another origin. Context routes
// include the workers that read the name index, Tabix blocks and reference.
async function serveFiles(page, files) {
  const requests = new Set();
  const ranges = new Set();
  const headers = {
    "access-control-allow-origin": "*", "access-control-allow-headers": "*",
    "access-control-expose-headers": "Content-Range", "accept-ranges": "bytes",
  };
  await page.context().route(folder + "**", route => {
    const request = route.request();
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    const name = request.url().slice(folder.length);
    const bytes = files[name];
    if (!bytes || request.method() !== "GET") return route.abort();
    requests.add(name);
    const body = Buffer.from(bytes);
    const range = /^bytes=(\d+)-(\d*)$/.exec(request.headers().range);
    if (!range) return route.fulfill({ headers, body });
    ranges.add(name);
    const start = Number(range[1]), end = Math.min(Number(range[2] || Infinity), body.length - 1);
    return route.fulfill({ status: 206, body: body.subarray(start, end + 1),
      headers: { ...headers, "content-range": "bytes " + start + "-" + end + "/" + body.length } });
  });
  return { requests, ranges };
}

async function openHub(page, files, site) {
  const { requests, ranges } = await serveFiles(page, files);
  await page.context().route(site + "config.json", route =>
    route.fulfill({ json: { genomeCatalogUrl: folder + "index.json" } }));
  await page.goto(site);
  await button(page, "Decline").click();
  await button(page, id).waitFor();
  assert.deepEqual([...requests], ["index.json"]);
  await button(page, id).click();
  await page.locator("[data-eg-scroll-root] svg text").filter({ hasText: /^DEMO1$/ }).first().waitFor();
  assert.deepEqual(await page.locator(".TrackLegend-label").allTextContents(), ["Ruler", label]);
  const region = page.locator(".region-button");
  assert.equal(await region.innerText(), "ctgA:11-85");
  await region.click();
  await page.getByRole("combobox", { name: "Gene symbol or ID" }).fill("DEMO1");
  await page.getByRole("option", { name: /DEMO1/ }).click();
  await page.getByText("2 isoforms", { exact: true }).waitFor();
  assert.deepEqual(await page.locator(".eg-iso-list button strong").allTextContents(), ["DEMO_T1", "DEMO_T2"]);
  await page.keyboard.press("Escape");

  await button(page, "Apps").click();
  await button(page, "Fetch Sequence").click();
  await button(page, "Fetch").click();
  const bases = readFileSync("docs/static/downloads/local/example.fa", "utf8")
    .split(">ctgB")[0].split("\n").slice(1).join("").slice(10, 85);
  assert.equal(await page.locator("pre.FetchSequence-seq").innerText(), ">ctgA:11-85\n" + bases);
  assert.ok(ranges.has("reference.fa"));
  assert.ok([...ranges].some(name => name.endsWith(".refbed.gz")));
  assert.ok([...requests].some(name => name.endsWith(".tbi")));
  assert.ok([...requests].some(name => name.endsWith(".names.tsv.gz")));
}

// Another reader saves the assembly JSON locally and changes its defaults.
// No requests should reach the data host while editing or downloading JSON.
async function editGenome(page, files, site) {
  const assembly = json(files[id + ".json"]);
  const updated = "genes-v2.refbed.gz";
  const { requests } = await serveFiles(page, { ...files,
    ...Object.fromEntries(["", ".tbi", ".names.tsv.gz"].map(suffix =>
      [updated + suffix, files["track-001.refbed.gz" + suffix]])),
  });
  const click = name => button(page, name).click();
  const field = name => page.getByRole("dialog").getByLabel(name, { exact: true });
  await page.goto(site);
  await click("Decline");
  await click("Add custom genome");
  await click("Import JSON");
  await page.locator('input[type=file][accept=".json"]').setInputFiles({
    name: id + ".json", mimeType: "application/json", buffer: Buffer.from(files[id + ".json"]),
  });
  await page.getByLabel("Remember public FASTA for " + id).check();
  await click("Import genome");
  await button(page, "View").waitFor();
  await click("Manage genomes");
  await click("Edit " + id);
  await field("Display name").fill("Teaching assembly");
  await field("Opening region").fill("ctgA:1-9999");
  assert.ok(await button(page, "Save changes").isDisabled());
  await field("Opening region").fill("ctgA:1-100");
  await click("Edit " + label);
  await field("Track label").fill("Demo genes v2");
  await field("refBed URL").fill(folder + updated + "?secret=value");
  assert.ok(await button(page, "Save changes").isDisabled());
  await field("refBed URL").fill(folder + updated);
  await click("Save changes");
  await page.getByText(/Saved Teaching assembly/).waitFor();
  await page.reload();
  const tab = button(page, "Add custom genome");
  if (await tab.getAttribute("aria-pressed") !== "true") await tab.click();
  await click("Manage genomes");
  await field("Find a saved genome").fill("teaching");
  const pending = page.waitForEvent("download");
  await click("Download JSON for " + id);
  const saved = json(readFileSync(await (await pending).path()));
  assert.equal(saved.id, id);
  assert.equal(saved.name, assembly.name);
  assert.equal(saved.displayName, "Teaching assembly");
  assert.equal(saved.customGenome, undefined);
  assert.deepEqual(saved.publicFasta, assembly.publicFasta);
  assert.deepEqual(saved.chromosomes, assembly.chromosomes);
  assert.equal(saved.annotationTracks.Genes[0].url, folder + updated);
  assert.equal(saved.defaultTracks[1].indexUrl, folder + updated + ".tbi");
  assert.equal(saved.defaultTracks[1].options.searchIndex, folder + updated + ".names.tsv.gz");
  await click("Edit " + id);
  await click("Remove Demo genes v2");
  await click("Cancel");
  await click("Discard");
  await page.getByRole("dialog").getByRole("button", { name: "My genomes" }).click();
  await page.getByText("Teaching assembly", { exact: true }).first().waitFor();
  assert.equal(requests.size, 0);
  await click(id);
  await page.locator(".TrackLegend-label").filter({ hasText: "Demo genes v2" }).waitFor();
  const region = page.locator(".region-button");
  assert.equal(await region.innerText(), "ctgA:1-100");
  await region.click();
  await page.getByRole("combobox", { name: "Gene symbol or ID" }).fill("DEMO1");
  await page.getByRole("option", { name: /DEMO1/ }).click();
  await page.getByText("2 isoforms", { exact: true }).waitFor();
  assert.ok(requests.has(updated + ".names.tsv.gz"));
  assert.ok(!requests.has("track-001.refbed.gz.names.tsv.gz"));
  console.log("Passed custom genome edit, saved FASTA, collection rename, discard and updated gene search.");
}

export async function checkGenomeHubExport(offlineContext, site) {
  async function onDevice(run) {
    const context = await offlineContext();
    const errors = [];
    try {
      const page = await context.newPage();
      page.setDefaultTimeout(12000);
      page.on("pageerror", error => errors.push(error.message));
      const result = await run(page);
      assert.deepEqual(errors, []);
      return result;
    } finally {
      await context.close();
    }
  }

  const files = await onDevice(async page => {
    const contacts = [];
    page.context().on("request", request => {
      if (request.url().startsWith(folder)) contacts.push(request.url());
    });
    await page.goto(site);
    await button(page, "Decline").click();
    const contents = await exportHub(page);
    assert.deepEqual(contacts, [], "Export should not contact the proposed host");
    return contents;
  });
  await onDevice(page => openHub(page, files, site));
  await onDevice(page => editGenome(page, files, site));
  console.log("Passed GenomeHub export, hosted genome picker, searchable genes and FASTA byte ranges.");
}
