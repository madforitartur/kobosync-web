import { NextRequest, NextResponse } from "next/server";
import { SHARE_LINK_DAYS, createZipToken } from "@/lib/auth";
import { getBookById } from "@/lib/firebase/books";
import { track } from "@/lib/firebase/activity";
import { currentUserId } from "@/lib/session";

export const runtime = "nodejs";

/** Cria um link temporário que descarrega os livros indicados num único ZIP (abre no browser do telemóvel). */
export async function POST(request: NextRequest) {
  const body = (await request.json().catch(() => ({}))) as { ids?: unknown };
  const wanted = Array.isArray(body.ids) ? body.ids.filter((x): x is string => typeof x === "string").slice(0, 20) : [];
  const ids: string[] = [];
  for (const id of wanted) if (await getBookById(id).catch(() => null)) ids.push(id);
  const token = await createZipToken(ids);
  if (!token) return NextResponse.json({ error: "Sem livros" }, { status: 400 });
  track({ uid: await currentUserId(), type: "share", detail: `link ZIP com ${ids.length} livro${ids.length !== 1 ? "s" : ""}` });
  return NextResponse.json({ url: `${request.nextUrl.origin}/api/share/zip/${token}`, count: ids.length, days: SHARE_LINK_DAYS });
}
