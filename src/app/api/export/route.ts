import { NextRequest, NextResponse } from "next/server";
import { requireAdmin } from "@/lib/admin-guard";
import { track } from "@/lib/firebase/activity";
import { getAllBooksCached } from "@/lib/firebase/books";
import { folderLabels } from "@/lib/firebase/drive-folders";
import { getServerConfig } from "@/lib/env";
import { currentUserId } from "@/lib/session";
import { buildCsv, buildXlsx, sortRows, toRow } from "@/lib/books-export";

export const runtime = "nodejs";
export const maxDuration = 60;

/** GET /api/export?format=xlsx|csv — lista de todos os livros visíveis (EPUB e PDF). Só administrador. */
export async function GET(request: NextRequest) {
  const denied = await requireAdmin();
  if (denied) return denied;
  try {
    const fmt = request.nextUrl.searchParams.get("format") === "csv" ? "csv" : "xlsx";
    const [epubs, pdfs, labels] = await Promise.all([
      getAllBooksCached(true, "epub"),
      getAllBooksCached(true, "pdf"),
      folderLabels(getServerConfig().googleDriveFolderId),
    ]);
    const folder = (root?: string | null) => (root ? labels.get(root) ?? "Pasta removida" : "");
    const rows = sortRows([
      ...epubs.filter((b) => !b.hidden).map((b) => toRow(b, "EPUB", folder(b.drive_root))),
      ...pdfs.filter((b) => !b.hidden).map((b) => toRow(b, "PDF", folder(b.drive_root))),
    ]);
    track({ uid: await currentUserId(), type: "admin", detail: `Exportou a lista de livros (${rows.length}, ${fmt.toUpperCase()})` });

    const stamp = new Date().toISOString().slice(0, 10);
    const headers = { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" };
    if (fmt === "csv") {
      return new NextResponse(buildCsv(rows), { headers: { ...headers, "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="livros-${stamp}.csv"` } });
    }
    return new NextResponse(Buffer.from(await buildXlsx(rows)), {
      headers: { ...headers, "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "Content-Disposition": `attachment; filename="livros-${stamp}.xlsx"` },
    });
  } catch {
    return NextResponse.json({ error: "Não foi possível gerar a exportação." }, { status: 500 });
  }
}
