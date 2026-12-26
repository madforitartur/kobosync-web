import { NextResponse } from "next/server";
import { getAudiobooks } from "@/lib/audiobooks";

export const runtime = "nodejs";
export const maxDuration = 30;

export async function GET() {
  try {
    return NextResponse.json(await getAudiobooks(), { headers: { "Cache-Control": "private, max-age=300" } });
  } catch {
    return NextResponse.json({ error: "Não foi possível obter os audiobooks." }, { status: 502 });
  }
}
