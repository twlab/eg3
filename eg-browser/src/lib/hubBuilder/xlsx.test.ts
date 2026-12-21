import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { DOMParser } from "@xmldom/xmldom";
import { strToU8, zipSync } from "fflate";
import { readWorkbook } from "./xlsx";

// Node has no DOMParser. Only tests use the XML parser already in the workspace.
beforeAll(() => vi.stubGlobal("DOMParser", DOMParser));
afterAll(() => vi.unstubAllGlobals());

function book(rows: string, other = "<worksheet><sheetData/></worksheet>", target = "worksheets/one.xml") {
  const entries = {
    "xl/workbook.xml": `<workbook xmlns:r="urn:rel"><sheets>
      <sheet name="First" r:id="r2"/><sheet name="Second" r:id="r1"/>
    </sheets></workbook>`,
    "xl/_rels/workbook.xml.rels": `<Relationships>
      <Relationship Id="r1" Type="rel/worksheet" Target="/xl/worksheets/two.xml"/>
      <Relationship Id="r2" Type="rel/worksheet" Target="${target}"/>
    </Relationships>`,
    "xl/worksheets/one.xml": `<worksheet xmlns="urn:workbook"><sheetData>${rows}</sheetData></worksheet>`,
    "xl/worksheets/two.xml": other,
    "xl/sharedStrings.xml": "<sst><si><t>URL</t></si><si><r><t>Na</t></r><r><t>me</t></r></si></sst>",
  };
  const bytes = zipSync(Object.fromEntries(Object.entries(entries).map(([name, xml]) => [name, strToU8(xml)])));
  return new File([bytes], "tracks.xlsx");
}

it("lists sheets in workbook order and reads relative and absolute targets by relationship ID", async () => {
  const result = await readWorkbook(book(`
    <row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c><c r="C1" t="str"><v>Visible</v></c></row>
    <row r="2"><c r="A2" t="inlineStr"><is><t>https://host/a?x=1&amp;y=2</t></is></c><c r="C2" t="b"><v>1</v></c></row>
    <row r="4"><c r="A4" t="str"><f>LOWER(B1)</f><v>name</v></c><c r="B4"><v>42</v></c></row>
    <row r="5"><c r="D5" t="inlineStr"><is><r><t>β</t></r><r><t>eta</t></r></is></c></row>`,
    '<worksheet><sheetData><row><c t="b"><v>0</v></c></row></sheetData></worksheet>'));
  expect(result.names).toEqual(["First", "Second"]);
  expect(await result.read(0)).toEqual([
    ["URL", "Name", "Visible"],
    ["https://host/a?x=1&y=2", "", "true"],
    ["", "", ""],
    ["name", "42", ""],
    ["", "", "", "βeta"],
  ]);
  expect(await result.read(1)).toEqual([["false"]]);
  await expect(result.read(2)).rejects.toThrow(/worksheet/);
});

it("does not load external targets or parse document types, and reads sheets only on demand", async () => {
  await expect(readWorkbook(book("", "", "https://example.org/xl/worksheets/file.xml"))).rejects.toThrow(/workbook/);
  const result = await readWorkbook(book("", '<!DOCTYPE worksheet><worksheet><sheetData/></worksheet>'));
  expect(await result.read(0)).toEqual([]);
  await expect(result.read(1)).rejects.toThrow(/workbook/);
});

it.each([
  ['<row r="5002"/>', /5,000/],
  ['<row><c r="CW1"/></row>', /100 columns/],
  ['<row><c r="A1"><f>RAND()</f></c></row>', /A1 needs a saved value/],
  ['<row><c r="A1" t="e"><v>#REF!</v></c></row>', /A1 needs a saved value/],
  ['<row><c t="s"><v>4</v></c></row>', /workbook/],
  ['<row><c t="b"><v>invalid</v></c></row>', /true or false/],
])("rejects unusable cells and out-of-bounds addresses (%s)", async (row, error) => {
  await expect((await readWorkbook(book(row))).read(0)).rejects.toThrow(error);
});

it("bounds the uploaded size and actual inflated size of each selected worksheet", async () => {
  await expect(readWorkbook(new File([new Uint8Array(8 * 1024 ** 2 + 1)], "large.xlsx"))).rejects.toThrow(/8 MiB/);
  const result = await readWorkbook(book(" ".repeat(8 * 1024 ** 2)));
  await expect(result.read(0)).rejects.toThrow(/decompression/);
});
