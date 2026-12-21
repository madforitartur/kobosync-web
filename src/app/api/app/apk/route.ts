import { APK_DOWNLOAD_URL } from "@/lib/apk-release";

export const runtime = "nodejs";
export const maxDuration = 60;

/** GET /api/app/apk — entrega o APK da app Android. O servidor vai buscá-lo à release; o utilizador só vê este endereço. */
export async function GET() {
  try {
    const upstream = await fetch(APK_DOWNLOAD_URL, { redirect: "follow", cache: "no-store" });
    if (!upstream.ok || !upstream.body) {
      return Response.json({ error: "A app Android não está disponível neste momento." }, { status: 502 });
    }
    const headers = new Headers({
      "Content-Type": "application/vnd.android.package-archive",
      "Content-Disposition": 'attachment; filename="KoboSync.apk"',
      "Cache-Control": "private, no-store",
    });
    const len = upstream.headers.get("content-length");
    if (len) headers.set("Content-Length", len);
    return new Response(upstream.body, { status: 200, headers });
  } catch {
    return Response.json({ error: "A app Android não está disponível neste momento." }, { status: 502 });
  }
}
