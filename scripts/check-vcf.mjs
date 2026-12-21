// Exercise the browser-only VCF reader with synthetic indexed variants. No external requests.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { chromium } from "playwright-core";

const basic = process.argv.includes("--basic");
const dist = path.resolve(basic ? "eg-browser/dist-basic" : "eg-browser/dist");
const site = "https://epigenomegateway.wustl.edu/browser/";
const chrome = process.env.CHROME_PATH;
const browser = await chromium.launch(chrome ? { executablePath: chrome } : { channel: "chrome" });
const temp = mkdtempSync(path.join(tmpdir(), "eg-vcf-"));

try {
  execFileSync(process.env.PYTHON || "python3", ["-c", `
import os, pysam, sys
header = """##fileformat=VCFv4.2
##contig=<ID=chr17,length=83257441>
##INFO=<ID=AF,Number=A,Type=Float,Description="Allele frequency">
##FORMAT=<ID=GT,Number=1,Type=String,Description="Genotype">
#CHROM\\tPOS\\tID\\tREF\\tALT\\tQUAL\\tFILTER\\tINFO\\tFORMAT\\tSample1
"""
for name, positions in [("initial", [7660025]), ("replacement", [7660025, 7660075]), ("local", [7660050])]:
    path = os.path.join(sys.argv[1], name + ".vcf.gz")
    with pysam.BGZFile(path, "wb") as f:
        f.write(header.encode())
        for pos in positions:
            f.write(f"chr17\\t{pos}\\trs{pos}\\tA\\tG\\t50\\tPASS\\tAF=0.5\\tGT\\t0/1\\n".encode())
    pysam.tabix_index(path, preset="vcf")
`, temp]);

  const page = await browser.newPage({ viewport: { width: 1280, height: 860 }, serviceWorkers: "block" });
  page.setDefaultTimeout(12000);
  const errors = [], requests = [], scripts = [];
  page.on("pageerror", error => errors.push(error.message));
  let revision = "initial";
  await page.route("**/*", route => {
    const url = new URL(route.request().url());
    if (!url.href.startsWith(site)) return route.abort();
    const name = url.pathname.slice("/browser/".length) || "index.html";
    if (/VcfSource-[^/]+\.js$/.test(name)) scripts.push(name);
    if (name === "variants.vcf.gz" || name === "variants.vcf.gz.tbi") {
      if (route.request().frame() !== page.mainFrame()) errors.push("Unexpected VCF request outside the page");
      requests.push(name);
      const file = revision + ".vcf.gz" + (name.endsWith(".tbi") ? ".tbi" : "");
      return route.fulfill({ body: readFileSync(path.join(temp, file)) });
    }
    const file = path.resolve(dist, name);
    if (!file.startsWith(dist + path.sep)) return route.abort();
    if (/\/assets\/genomes\/hg38-[\w-]+\.json$/.test(url.pathname)) {
      const genome = JSON.parse(readFileSync(file, "utf8"));
      genome.defaultTracks = [{ type: "ruler", name: "Ruler" }];
      return route.fulfill({ json: genome });
    }
    return route.fulfill({ path: file });
  });
  await page.goto(site + "?genome=hg38&position=chr17:7659000-7661000");
  const button = name => page.getByRole("button", { name, exact: true });
  const type = page.getByRole("combobox", { name: "Track type", exact: true });
  const row = name => page.locator("li.SortableItem").filter({
    has: page.locator(".TrackLegend-label").filter({ hasText: name }),
  });
  // VCF samples are parsed lazily. A structured clone via a worker loses the getter.
  async function checkVariant(label, pos, index = 0) {
    await page.locator(".eg-menu-anchor .eg-panel").waitFor({ state: "hidden" });
    await row(label).locator("svg rect[fill]").nth(index).click();
    await page.locator('a[href="https://www.ncbi.nlm.nih.gov/snp/rs' + pos + '"]').waitFor();
    const details = page.locator(".eg-gene-detail");
    await details.getByText("chr17:" + pos + "-" + pos, { exact: true }).waitFor();
    await details.getByRole("row", { name: "Sample1 0/1", exact: true }).waitFor();
    await page.keyboard.press("Escape");
  }

  await button("Decline").click();
  await page.locator(".TrackLegend-label").filter({ hasText: "Ruler" }).waitFor();
  // Run this first. An existing remote track can legitimately refetch
  // during layout changes, which would obscure the local-only assertion.
  await button("Tracks").click();
  await button("Local Tracks").click();
  await type.selectOption("vcf");
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: /Choose files/ }).click();
  const local = path.join(temp, "local.vcf.gz");
  await (await chooser).setFiles([local, local + ".tbi"]);
  assert.equal(scripts.length, 0, "Wait for a VCF track before fetching its reader");
  await button("Add Track").click();
  await page.keyboard.press("Escape");
  await checkVariant("local.vcf.gz", 7660050);
  assert.deepEqual(requests, []);
  assert.equal(scripts.length, 1);

  await button("Tracks").click();
  await button("Remote Tracks").click();
  await type.selectOption("vcf");
  await page.getByLabel("File URL", { exact: true }).fill(site + "variants.vcf.gz");
  await page.getByLabel(/Track label/).fill("Variants");
  await button("Add Track").click();
  await page.keyboard.press("Escape");
  await checkVariant("Variants", 7660025);
  assert.equal(scripts.length, 1);

  // Replace the data and index at the same URLs. Reload must expose the second record.
  revision = "replacement";
  requests.length = 0;
  await row("Variants").locator(".TrackLegend-label").click({ button: "right" });
  await button("Reload track").click();
  await checkVariant("Variants", 7660075, 1);
  assert.deepEqual(new Set(requests), new Set(["variants.vcf.gz", "variants.vcf.gz.tbi"]));

  assert.equal(scripts.length, 1, "Reuse the VCF reader across tracks and reloads");
  assert.deepEqual(errors, []);
  console.log(basic ? "Basic" : "Full", "passed VCF loading, genotypes, same-URL reload and local file checks.");
} finally {
  await browser.close();
  rmSync(temp, { recursive: true, force: true });
}
