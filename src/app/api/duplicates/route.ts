import { NextRequest, NextResponse } from "next/server";
import { requireBookManager } from "@/lib/admin-guard";
import { track } from "@/lib/firebase/activity";
import { currentUserId } from "@/lib/session";
import { getServerConfig } from "@/lib/env";
import { getAllBooksCached, patchBooks, type BookPatch } from "@/lib/firebase/books";
import { folderLabels } from "@/lib/firebase/drive-folders";
import { bestOf, findDuplicateGroups, isMainBook, isPending, mainDiagnostics, mainFolderPatches, visibleSiblings, visibleSiblingsIndex } from "@/lib/duplicates";
import { parseFolderIds } from "@/lib/google-drive";
import { refreshDriveRoots } from "@/services/sync-library";
import type { Book } from "@/types/library";

export const runtime = "nodejs";
export const maxDuration = 300;
const NO_STORE = { "Cache-Control": "no-store" };

const mainRoots = () => new Set(parseFolderIds(getServerConfig().googleDriveFolderId));

const slim = (b: Book, labels: Map<string, string>, roots: ReadonlySet<string>) => ({
  id: b.id, title: b.title, author: b.author, filesize: b.filesize, created_at: b.created_at,
  cover_url: b.cover_url, hidden: !!b.hidden, dup_ok: !!b.dup_ok,
  main: isMainBook(b, roots),
  folder: b.drive_root ? labels.get(b.drive_root) ?? "Pasta removida" : null,
});

export async function GET() {
  const denied = await requireBookManager();
  if (denied) return denied;
  // Em paralelo; a lista vem da cache do servidor (as escritas invalidam-na), em vez de reler tudo do Firestore.
  const roots = mainRoots();
  const [all, labels] = await Promise.all([getAllBooksCached(false), folderLabels(getServerConfig().googleDriveFolderId)]);
  const groups = findDuplicateGroups(all).filter(isPending).map((g) => ({ key: g.key, books: g.books.map((b) => slim(b, labels, roots)) }));
  // Para cada escondido, a(s) versão(ões) que estão em uso, para o administrador poder trocar.
  const siblings = visibleSiblingsIndex(all);
  const hidden = all.filter((b) => b.hidden).map((b) => ({ ...slim(b, labels, roots), current: (siblings.get(b.id) ?? []).map((x) => slim(x, labels, roots)) }));
  // Quantas alterações faria "Aplicar a pasta principal" (para o botão e a confirmação).
  const plan = mainFolderPatches(all, roots, false);
  const mainPlan = { hide: plan.filter((p) => p.hidden).length, show: plan.filter((p) => !p.hidden).length };
  const diag = mainDiagnostics(all, roots);
  return NextResponse.json({ groups, hidden, total: all.length, mainPlan, diag: { noMain: diag.noMain.slice(0, 15), noMainCount: diag.noMain.length, unknown: diag.unknown } }, { headers: NO_STORE });
}

export async function POST(request: NextRequest) {
  const denied = await requireBookManager();
  if (denied) return denied;
  const body = await request.json().catch(() => ({}));
  const ids = Array.isArray(body?.ids) ? (body.ids as unknown[]).filter((x): x is string => typeof x === "string").slice(0, 2000) : [];
  const action = body?.action;

  let patches: BookPatch[] = [];
  if (action === "hide") patches = ids.map((id) => ({ id, hidden: true }));
  else if (action === "unhide") patches = ids.map((id) => ({ id, hidden: false, dup_ok: true })); // reposto = decisão de manter
  else if (action === "swap") {
    // Põe a versão escondida em uso e esconde as que estavam visíveis.
    const all = await getAllBooksCached(true);
    const target = ids[0] ? all.find((b) => b.id === ids[0]) : undefined;
    if (!target) return NextResponse.json({ error: "Livro não encontrado." }, { status: 404 });
    patches = [...visibleSiblings(all, target.id).map((b) => ({ id: b.id, hidden: true })), { id: target.id, hidden: false, dup_ok: true }];
  } else if (action === "keep") patches = ids.map((id) => ({ id, dup_ok: true }));
  else if (action === "main") {
    // Primeiro atualiza a pasta de cada livro a partir do Drive (se falhar, usa a que já está registada).
    let rootsFixed = 0;
    try { rootsFixed = await refreshDriveRoots(); } catch { /* segue com os dados guardados */ }
    patches = mainFolderPatches(await getAllBooksCached(true), mainRoots(), false);
    await patchBooks(patches);
    track({ uid: await currentUserId(), type: "admin", detail: `Duplicados (main): ${patches.length} livro(s); pastas corrigidas: ${rootsFixed}` });
    return NextResponse.json({ changed: patches.length, rootsFixed }, { headers: NO_STORE });
  }
  else if (action === "auto") {
    const all = await getAllBooksCached(true);
    for (const g of findDuplicateGroups(all).filter(isPending)) {
      const keep = bestOf(g.books.filter((b) => !b.hidden), mainRoots());
      for (const b of g.books) if (!b.hidden && b.id !== keep.id) patches.push({ id: b.id, hidden: true });
    }
  } else return NextResponse.json({ error: "Ação inválida." }, { status: 400 });

  await patchBooks(patches);
  track({ uid: await currentUserId(), type: "admin", detail: `Duplicados (${action}): ${patches.length} livro(s)` });
  return NextResponse.json({ changed: patches.length }, { headers: NO_STORE });
}
