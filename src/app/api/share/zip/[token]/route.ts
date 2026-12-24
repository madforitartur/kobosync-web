import { NextRequest, NextResponse } from "next/server";
import JSZip from "jszip";
import { verifyZipToken } from "@/lib/auth";
import { getBookById } from "@/lib/firebase/books";
import { track } from "@/lib/firebase/activity";
import { downloadFromDriveWithConfig } from "@/lib/google-drive";

export const runtime = "nodejs";
export const maxDuration = 60;

const clean = (t: string) => t.replace(/^#?\d+[\s._\-]+/, "").replace(/_/g, " ").replace(/[\\/:*?"<>|]+/g, "-").replace(/\s{2,}/g, " ").trim() || "livro";

/** Descarrega vários livros num ZIP através de um link assinado e com validade (sem login). */
export async function GET(_req: NextRequest, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const ids = await verifyZipToken(token);
  if (!ids) return new NextResponse("Link inválido ou expirado.", { status: 410 });

  const zip = new JSZip();
  const used = new Set<string>();
  const titles: string[] = [];
  let next = 0;
  const worker = async () => {
    while (next < ids.length) {
      const id = ids[next++];
      const book = await getBookById(id).catch(() => null);
      if (!book?.drive_file_id) continue;
      const buf = await downloadFromDriveWithConfig(book.drive_file_id).catch(() => null);
      if (!buf || buf.byteLength < 100) continue;
      let name = clean(book.title ?? "livro"), n = 2;
      while (used.has(name.toLowerCase())) name = `${clean(book.title ?? "livro")} (${n++})`;
      used.add(name.toLowerCase());
      zip.file(`${name}.epub`, buf);
      titles.push(book.title ?? "livro");
    }
  };
  await Promise.all([worker(), worker(), worker(), worker()]);
  if (!titles.length) return new NextResponse("Livros não disponíveis.", { status: 404 });

  const data = await zip.generateAsync({ type: "uint8array", compression: "STORE" });
  track({ uid: "convidado", type: "share_download", detail: `ZIP via link (sem login): ${titles.slice(0, 5).join("; ")}${titles.length > 5 ? "…" : ""}` });
  // Em streaming para não esbarrar no limite de 4,5 MB das respostas normais da Vercel.
  const CHUNK = 256 * 1024;
  let pos = 0;
  const stream = new ReadableStream<Uint8Array>({
    pull(c) { if (pos >= data.length) return c.close(); c.enqueue(data.subarray(pos, pos + CHUNK)); pos += CHUNK; },
  });
  return new NextResponse(stream, {
    headers: {
      "Content-Type": "application/zip",
      "Content-Length": String(data.length),
      "Content-Disposition": `attachment; filename="kobosync-livros.zip"`,
      "Cache-Control": "private, no-store",
      "X-Robots-Tag": "noindex",
    },
  });
}
