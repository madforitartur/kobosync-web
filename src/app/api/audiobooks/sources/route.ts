import { NextRequest, NextResponse } from "next/server";
import { requireAdmin } from "@/lib/admin-guard";
import { track } from "@/lib/firebase/activity";
import { currentUserId } from "@/lib/session";
import { addAudioSource, listAudioSources, removeAudioSource } from "@/lib/firebase/audio-sources";
import { clearAudiobooksCache, scrapeSource, validSourceUrl } from "@/lib/audiobooks";

export const runtime = "nodejs";
export const maxDuration = 30;
const NO_STORE = { "Cache-Control": "no-store" };

export async function GET() {
  const denied = await requireAdmin();
  if (denied) return denied;
  return NextResponse.json({ sources: await listAudioSources() }, { headers: NO_STORE });
}

/** Adiciona uma página; só guarda se lá encontrar pelo menos um audiobook. */
export async function POST(request: NextRequest) {
  const denied = await requireAdmin();
  if (denied) return denied;
  const body = await request.json().catch(() => ({}));
  const u = validSourceUrl(typeof body?.url === "string" ? body.url.slice(0, 500) : "");
  if (!u) return NextResponse.json({ error: "Endereço inválido: usa um link http(s) público." }, { status: 400 });
  try {
    const found = await scrapeSource(u.toString(), typeof body?.label === "string" ? body.label : undefined);
    if (!found.length) return NextResponse.json({ error: "Não encontrei audiobooks nesta página (feed RSS, <audio> ou ligações para ficheiros mp3/m4a)." }, { status: 422 });
    const sources = await addAudioSource(u.toString(), body?.label);
    clearAudiobooksCache();
    track({ uid: await currentUserId(), type: "admin", detail: `Fonte de audiobooks adicionada: ${u.hostname}` });
    return NextResponse.json({ sources, found: found.length }, { headers: NO_STORE });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? `Não foi possível abrir a página (${e.message}).` : "Erro" }, { status: 400 });
  }
}

export async function DELETE(request: NextRequest) {
  const denied = await requireAdmin();
  if (denied) return denied;
  const url = request.nextUrl.searchParams.get("url") ?? "";
  const sources = await removeAudioSource(url);
  clearAudiobooksCache();
  track({ uid: await currentUserId(), type: "admin", detail: "Fonte de audiobooks removida" });
  return NextResponse.json({ sources }, { headers: NO_STORE });
}
