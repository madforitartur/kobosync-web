import { expect, test } from "@playwright/test";
import JSZip from "jszip";
import { buildXlsx, type ExportRow } from "../../src/lib/books-export";

const row = (o: Partial<ExportRow> = {}): ExportRow => ({ format: "EPUB", title: "Livro", author: "Autor", series: "", seriesIndex: null, language: "pt", sizeBytes: 1048576, folder: "", added: "", ...o });

test("Excel exportado: cabeçalho verde-claro a negrito e filtros ativos em todas as colunas", async () => {
  const zip = await JSZip.loadAsync(await buildXlsx([row(), row({ format: "PDF", title: "Outro" })]));
  const styles = await zip.file("xl/styles.xml")!.async("string");
  expect(styles).toContain('<fgColor rgb="FFC6E0B4"/>'); // verde-claro
  expect(styles).toMatch(/<xf [^>]*fontId="1" fillId="2"[^>]*applyFill="1"/); // estilo do cabeçalho: negrito + fundo
  const sheet = await zip.file("xl/worksheets/sheet1.xml")!.async("string");
  expect(sheet).toContain('<autoFilter ref="A1:J3"/>');
  expect(sheet).toMatch(/<c r="A1" t="inlineStr" s="1">/); // 1.ª célula usa o estilo do cabeçalho
  expect(sheet).toMatch(/<c r="J1" t="inlineStr" s="1">/); // e a última também
  const wb = await zip.file("xl/workbook.xml")!.async("string");
  expect(wb).toContain('name="_xlnm._FilterDatabase"');
  expect(wb).toContain("Livros!$A$1:$J$3");
});
