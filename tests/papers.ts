// Makes small real files for the tests: PDF, Word, Excel, PowerPoint.
import { zipSync, strToU8 } from "fflate";
const x = (s: string) => s.replaceAll("&", "&amp;").replaceAll("<", "&lt;");

export function pdf(pages: string[]): Uint8Array {
  const o: string[] = [];
  const kids = pages.map((_, i) => `${4 + i * 2} 0 R`).join(" ");
  o.push("<< /Type /Catalog /Pages 2 0 R >>", `<< /Type /Pages /Kids [${kids}] /Count ${pages.length} >>`, "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>");
  pages.forEach((p, i) => {
    const s = `BT /F1 12 Tf 72 760 Td 16 TL ${p.split("\n").map((l) => `(${l.replace(/[\\()]/g, "\\$&")}) Tj T*`).join(" ")} ET`;
    o.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 3 0 R >> >> /Contents ${5 + i * 2} 0 R >>`, `<< /Length ${s.length} >>\nstream\n${s}\nendstream`);
  });
  let t = "%PDF-1.4\n";
  const at: number[] = [];
  o.forEach((b, i) => { at.push(t.length); t += `${i + 1} 0 obj\n${b}\nendobj\n`; });
  const start = t.length;
  t += `xref\n0 ${o.length + 1}\n0000000000 65535 f \n${at.map((n) => `${String(n).padStart(10, "0")} 00000 n \n`).join("")}trailer\n<< /Size ${o.length + 1} /Root 1 0 R >>\nstartxref\n${start}\n%%EOF\n`;
  return new Uint8Array(Buffer.from(t, "latin1"));
}

/** null stands for a page break. */
export const docx = (paras: (string | null)[]) => zipSync({
  "[Content_Types].xml": strToU8("<Types/>"),
  "word/document.xml": strToU8(`<?xml version="1.0"?><w:document><w:body>${paras.map((p) => (p === null ? '<w:p><w:r><w:br w:type="page"/></w:r></w:p>' : `<w:p><w:r><w:t xml:space="preserve">${x(p)}</w:t></w:r></w:p>`)).join("")}</w:body></w:document>`),
});

export function xlsx(sheets: Record<string, (string | number)[][]>): Uint8Array {
  const shared: string[] = [], files: Record<string, Uint8Array> = {};
  const names = Object.keys(sheets);
  names.forEach((n, i) => {
    files[`xl/worksheets/sheet${i + 1}.xml`] = strToU8(`<worksheet><sheetData>${sheets[n].map((r, y) => `<row r="${y + 1}">${r.map((c, k) => { const ref = String.fromCharCode(65 + k) + (y + 1); if (typeof c === "number") return `<c r="${ref}"><v>${c}</v></c>`; if (/^date:/.test(c)) return `<c r="${ref}" s="1"><v>${c.slice(5)}</v></c>`; shared.push(c); return `<c r="${ref}" t="s"><v>${shared.length - 1}</v></c>`; }).join("")}</row>`).join("")}</sheetData></worksheet>`);
  });
  files["xl/workbook.xml"] = strToU8(`<workbook><sheets>${names.map((n, i) => `<sheet name="${x(n)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join("")}</sheets></workbook>`);
  files["xl/_rels/workbook.xml.rels"] = strToU8(`<Relationships>${names.map((_, i) => `<Relationship Id="rId${i + 1}" Target="worksheets/sheet${i + 1}.xml"/>`).join("")}</Relationships>`);
  files["xl/sharedStrings.xml"] = strToU8(`<sst>${shared.map((s) => `<si><t>${x(s)}</t></si>`).join("")}</sst>`);
  files["xl/styles.xml"] = strToU8('<styleSheet><cellXfs><xf numFmtId="0"/><xf numFmtId="14"/></cellXfs></styleSheet>');
  return zipSync(files);
}

export const pptx = (slides: string[]) => zipSync(Object.fromEntries(slides.map((s, i) => [`ppt/slides/slide${i + 1}.xml`, strToU8(`<p:sld><a:p><a:r><a:t>${x(s)}</a:t></a:r></a:p></p:sld>`)])));
