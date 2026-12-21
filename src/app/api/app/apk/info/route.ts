import { NextResponse } from "next/server";
import { getApkInfo } from "@/lib/apk-release";

export const runtime = "nodejs";

/** GET /api/app/apk/info — versão e tamanho do APK disponível (sem revelar onde está alojado). */
export async function GET() {
  const info = await getApkInfo();
  return NextResponse.json(info ?? {}, { headers: { "Cache-Control": "private, max-age=300" } });
}
