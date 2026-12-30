import { test } from "node:test";
import assert from "node:assert/strict";
import { deflateRawSync } from "node:zlib";
import { docxText } from "../src/lib/docxText.ts";

/** A one-file zip, laid out the way Word writes a .docx. */
function zip(name: string, text: string): Buffer {
  const data = deflateRawSync(Buffer.from(text));
  const local = Buffer.alloc(30 + name.length);
  local.writeUInt32LE(0x04034b50, 0);
  local.writeUInt16LE(8, 8);
  local.writeUInt32LE(data.length, 18);
  local.writeUInt16LE(name.length, 26);
  local.write(name, 30);
  const central = Buffer.alloc(46 + name.length);
  central.writeUInt32LE(0x02014b50, 0);
  central.writeUInt16LE(8, 10);
  central.writeUInt32LE(data.length, 20);
  central.writeUInt16LE(name.length, 28);
  central.write(name, 46);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(1, 10);
  end.writeUInt32LE(local.length + data.length, 16);
  return Buffer.concat([local, data, central, end]);
}

const p = (text: string, level?: number) =>
  `<w:p>${level === undefined ? "" : `<w:pPr><w:numPr><w:ilvl w:val="${level}"/><w:numId w:val="1"/></w:numPr></w:pPr>`}<w:r><w:t xml:space="preserve">${text}</w:t></w:r></w:p>`;

test("reads Word text and keeps automatic question numbers", () => {
  const xml = `<w:document><w:body>${p("Maths &amp; more")}${p("First", 0)}${p("part", 1)}${p("Second", 0)}<w:p><w:r><wp:posOffset>999</wp:posOffset></w:r></w:p></w:body></w:document>`;
  assert.equal(docxText(zip("word/document.xml", xml)), "Maths & more\n1. First\n(a) part\n2. Second");
});

test("returns nothing for a file that is not a Word document", () => {
  assert.equal(docxText(zip("other.xml", "<a/>")), "");
  assert.equal(docxText(Buffer.from("not a zip at all")), "");
});
