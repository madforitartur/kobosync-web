import { NextRequest, NextResponse } from "next/server";
import { getAllBooksCached } from "@/lib/firebase/books";
import { folderLabels } from "@/lib/firebase/drive-folders";
import { getServerConfig } from "@/lib/env";
import { visibleVersions } from "@/lib/duplicates";

export const runtime = "nodejs";

type Ctx = { params: Promise<{ id: string }> };

/** GET /api/books/:id/versions — as versões ativas (visíveis) do mesmo livro, para o utilizador escolher qual ler. */
export async function GET(_req: NextRequest, { params }: Ctx) {
  const { id } = await params;
  const all = await getAllBooksCached(false, "epub");
  const labels = await folderLabels(getServerConfig().googleDriveFolderId).catch(() => new Map<string, string>());
  const list = visibleVersions(all).get(id) ?? all.filter((b) => b.id === id && !b.hidden);
  const versions = list
    .map((b) => ({
      id: b.id, title: b.title, author: b.author, filesize: b.filesize, created_at: b.created_at, cover_url: b.cover_url,
      folder: b.drive_root ? labels.get(b.drive_root) ?? "Outra pasta" : null,
    }))
    .sort((a, b) => Number(b.folder === "Pasta principal") - Number(a.folder === "Pasta principal") || (b.filesize ?? 0) - (a.filesize ?? 0));
  return NextResponse.json({ versions }, { headers: { "Cache-Control": "private, max-age=20" } });
}
