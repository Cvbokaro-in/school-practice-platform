import { inflateRawSync } from "node:zlib";

/*
 * The words of a .docx (a zip holding word/document.xml), for the AI to read. Pictures are not carried over and equations
 * are flattened to their characters. Returns "" if this is not a readable Word file.
 */
export function docxText(zip: Buffer): string {
  try {
    const xml = entry(zip, "word/document.xml");
    return xml ? paragraphs(xml.toString("utf8")) : "";
  } catch {
    return "";
  }
}

function entry(zip: Buffer, name: string): Buffer | null {
  const end = zip.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  if (end < 0) return null;
  let at = zip.readUInt32LE(end + 16);
  for (let i = zip.readUInt16LE(end + 10); i > 0; i--) {
    const nameLength = zip.readUInt16LE(at + 28);
    if (zip.toString("utf8", at + 46, at + 46 + nameLength) === name) {
      const local = zip.readUInt32LE(at + 42);
      const start = local + 30 + zip.readUInt16LE(local + 26) + zip.readUInt16LE(local + 28);
      const data = zip.subarray(start, start + zip.readUInt32LE(at + 20));
      // the cap stops a tiny file that unpacks to gigabytes
      return zip.readUInt16LE(at + 10) === 8 ? inflateRawSync(data, { maxOutputLength: 8 * 1024 * 1024 }) : data;
    }
    at += 46 + nameLength + zip.readUInt16LE(at + 30) + zip.readUInt16LE(at + 32);
  }
  return null;
}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
const decode = (s: string) =>
  s.replace(/&(#x?[0-9a-f]+|\w+);/gi, (m, e) =>
    e[0] === "#" ? String.fromCodePoint(e[1] === "x" ? parseInt(e.slice(2), 16) : Number(e.slice(1))) : ENTITIES[e] ?? m);

function paragraphs(xml: string): string {
  // Word's automatic numbering is not part of the text, and question numbers are how answers are paired, so count it here.
  // shortcut: bulleted lists get numbers too; read word/numbering.xml if that ever confuses the pairing.
  const counts = new Map<string, number[]>();
  return xml
    .split("</w:p>")
    .map((p) => {
      let line = "";
      for (const m of p.matchAll(/<(?:w|m):t(?:\s[^>]*)?>([^<]*)<\/(?:w|m):t>|<w:(tab|br)\b[^>]*\/>/g)) {
        line += m[2] ? (m[2] === "tab" ? " " : "\n") : decode(m[1]);
      }
      const list = p.match(/<w:numId w:val="(\d+)"/)?.[1];
      if (!list || list === "0" || !line.trim()) return line;
      const level = Number(p.match(/<w:ilvl w:val="(\d+)"/)?.[1] ?? 0);
      const at = counts.get(list) ?? [];
      at.length = level + 1;
      at[level] = (at[level] ?? 0) + 1;
      counts.set(list, at);
      return `${level ? `(${String.fromCharCode(96 + at[level])}) ` : `${at[level]}. `}${line}`;
    })
    .filter((line) => line.trim())
    .join("\n");
}
