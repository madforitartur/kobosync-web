import JSZip from "jszip";
import type { Book } from "@/types/library";

/** Uma linha da tabela exportada. */
export type ExportRow = {
  format: "EPUB" | "PDF";
  title: string;
  author: string;
  series: string;
  seriesIndex: number | null;
  language: string;
  sizeBytes: number | null;
  folder: string;
  added: string;
};

export const HEADERS = ["Formato", "Título", "Autor", "Série", "N.º na série", "Língua", "Tamanho (MB)", "Tamanho (bytes)", "Pasta", "Adicionado"];

export function toRow(b: Book, format: "EPUB" | "PDF", folder: string): ExportRow {
  const added = b.created_at ? String(b.created_at).slice(0, 10) : "";
  return {
    format,
    title: b.title ?? "",
    author: b.author ?? "",
    series: b.series ?? "",
    seriesIndex: typeof b.series_index === "number" ? b.series_index : null,
    language: b.language ?? "",
    sizeBytes: typeof b.filesize === "number" && b.filesize > 0 ? b.filesize : null,
    folder,
    added,
  };
}

/** EPUBs primeiro, depois PDFs; dentro de cada grupo por título. */
export function sortRows(rows: ExportRow[]): ExportRow[] {
  return [...rows].sort((a, b) => (a.format === b.format ? 0 : a.format === "EPUB" ? -1 : 1) || a.title.localeCompare(b.title, "pt", { sensitivity: "base" }));
}

const mb = (n: number | null) => (n === null ? null : Math.round((n / 1048576) * 100) / 100);

// ── CSV (UTF-8 com BOM e ";" para o Excel em português abrir bem) ──────────────
// Valores que começam por = + - @ são prefixados para não serem lidos como fórmulas.
const csvCell = (v: string | number | null): string => {
  if (v === null) return "";
  let s = typeof v === "number" ? String(v).replace(".", ",") : v;
  if (typeof v === "string" && /^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[";\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

export function buildCsv(rows: ExportRow[]): string {
  const lines = [HEADERS.map(csvCell).join(";")];
  for (const r of rows) lines.push([r.format, r.title, r.author, r.series, r.seriesIndex, r.language, mb(r.sizeBytes), r.sizeBytes, r.folder, r.added].map(csvCell).join(";"));
  return "﻿" + lines.join("\r\n") + "\r\n";
}

// ── XLSX mínimo (sem dependências além do JSZip): 1 folha, cabeçalho a negrito, filtros, 1.ª linha fixa ──
const xml = (s: string) => s.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const col = (i: number) => String.fromCharCode(65 + i);
const WIDTHS = [9, 48, 30, 26, 11, 9, 14, 16, 22, 12];

export async function buildXlsx(rows: ExportRow[]): Promise<Uint8Array> {
  const str = (ref: string, v: string, s = 0) => (v === "" ? "" : `<c r="${ref}" t="inlineStr"${s ? ` s="${s}"` : ""}><is><t xml:space="preserve">${xml(v)}</t></is></c>`);
  const num = (ref: string, v: number | null, s = 0) => (v === null ? "" : `<c r="${ref}"${s ? ` s="${s}"` : ""}><v>${v}</v></c>`);

  const head = `<row r="1">${HEADERS.map((h, i) => str(`${col(i)}1`, h, 1)).join("")}</row>`;
  const body = rows.map((r, i) => {
    const n = i + 2;
    return `<row r="${n}">${[
      str(`A${n}`, r.format), str(`B${n}`, r.title), str(`C${n}`, r.author), str(`D${n}`, r.series), num(`E${n}`, r.seriesIndex),
      str(`F${n}`, r.language), num(`G${n}`, mb(r.sizeBytes), 2), num(`H${n}`, r.sizeBytes, 3), str(`I${n}`, r.folder), str(`J${n}`, r.added),
    ].join("")}</row>`;
  }).join("");
  const last = `${col(HEADERS.length - 1)}${rows.length + 1}`;

  const sheet = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>${WIDTHS.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join("")}</cols><sheetData>${head}${body}</sheetData><autoFilter ref="A1:${last}"/></worksheet>`;

  const zip = new JSZip();
  zip.file("[Content_Types].xml", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>`);
  zip.file("_rels/.rels", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`);
  zip.file("xl/workbook.xml", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Livros" sheetId="1" r:id="rId1"/></sheets><definedNames><definedName name="_xlnm._FilterDatabase" localSheetId="0" hidden="1">Livros!$A$1:$${col(HEADERS.length - 1)}$${rows.length + 1}</definedName></definedNames></workbook>`);
  zip.file("xl/_rels/workbook.xml.rels", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`);
  zip.file("xl/styles.xml", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><numFmts count="1"><numFmt numFmtId="164" formatCode="0.00"/></numFmts><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFC6E0B4"/><bgColor indexed="64"/></patternFill></fill></fills><borders count="2"><border><left/><right/><top/><bottom/><diagonal/></border><border><left/><right/><top/><bottom style="thin"><color rgb="FF70AD47"/></bottom><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="4"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment vertical="center"/></xf><xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/><xf numFmtId="3" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`);
  zip.file("xl/worksheets/sheet1.xml", sheet);
  return zip.generateAsync({ type: "uint8array", compression: "DEFLATE" });
}
