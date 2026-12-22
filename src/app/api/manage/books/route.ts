import { NextRequest, NextResponse } from "next/server";
import { requireBookManager } from "@/lib/admin-guard";
import { getAllBooksCached, queryBooks } from "@/lib/firebase/books";
import { folderLabels } from "@/lib/firebase/drive-folders";
import { getServerConfig } from "@/lib/env";
import { findDuplicateGroups, visibleVersions } from "@/lib/duplicates";

export const runtime = "nodejs";

const PAGE = 40;
type Filter = "all" | "repeated" | "hidden";

/**
 * GET /api/manage/books?q=&filter=all|repeated|hidden&page=
 * Todos os livros (também os escondidos) para o administrador/gestor decidir o que está na prateleira.
 */
export async function GET(request: NextRequest) {
  const denied = await requireBookManager();
  if (denied) return denied;
  const sp = request.nextUrl.searchParams;
  const filter: Filter = sp.get("filter") === "repeated" ? "repeated" : sp.get("filter") === "hidden" ? "hidden" : "all";
  const page = Math.max(1, Number(sp.get("page")) || 1);
  try {
    const all = await getAllBooksCached(false, "epub");
    const repeatedIds = new Set(findDuplicateGroups(all).flatMap((g) => g.books.map((b) => b.id)));
    const versions = visibleVersions(all);
    const labels = await folderLabels(getServerConfig().googleDriveFolderId).catch(() => new Map<string, string>());

    const { books } = await queryBooks({ includeHidden: true, q: sp.get("q")?.trim() || undefined });
    const filtered = books.filter((b) => (filter === "hidden" ? !!b.hidden : filter === "repeated" ? repeatedIds.has(b.id) : true));
    const slice = filtered.slice((page - 1) * PAGE, page * PAGE);
    const items = slice.map((b) => ({
      id: b.id, title: b.title, author: b.author, filesize: b.filesize, cover_url: b.cover_url, hidden: !!b.hidden,
      repeated: repeatedIds.has(b.id), versions: versions.get(b.id)?.length ?? 0,
      folder: b.drive_root ? labels.get(b.drive_root) ?? "Outra pasta" : null,
    }));
    return NextResponse.json(
      { items, total: filtered.length, page, totalPages: Math.max(1, Math.ceil(filtered.length / PAGE)), counts: { all: all.length, repeated: repeatedIds.size, hidden: all.filter((b) => b.hidden).length } },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Erro ao carregar." }, { status: 500 });
  }
}
