import { NextRequest, NextResponse } from "next/server";
import { currentUserId } from "@/lib/session";
import { track } from "@/lib/firebase/activity";
import { contentDisposition } from "@/lib/disposition";
import { epubFilename } from "@/lib/book-file";
import { getBookById } from "@/lib/firebase/books";
import { downloadFromDriveWithConfig } from "@/lib/google-drive";

export const runtime = "nodejs";
export const maxDuration = 60;

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const { id } = await params;
    const book = await getBookById(id);

    if (!book) {
      return NextResponse.json({ error: "Book not found" }, { status: 404 });
    }

    let buffer: ArrayBuffer | null = null;

    // 1. epub_url pública (se alguma vez tiver sido definida manualmente)
    if (book.epub_url) {
      const res = await fetch(book.epub_url);
      if (res.ok) buffer = await res.arrayBuffer();
    }

    // 2. Google Drive (fonte principal — os EPUBs nunca saem daqui)
    if (!buffer && book.drive_file_id) {
      buffer = await downloadFromDriveWithConfig(book.drive_file_id);
    }

    if (!buffer || buffer.byteLength < 100) {
      return NextResponse.json({ error: "EPUB nao disponivel" }, { status: 404 });
    }

    track({ uid: await currentUserId(), type: "download", bookId: id, title: book.title ?? undefined, detail: "EPUB" });

    const filename = epubFilename(book.title, book.author);

    return new NextResponse(buffer, {
      status: 200,
      headers: {
        "Content-Type": "application/epub+zip",
        "Content-Length": String(buffer.byteLength),
        "Content-Disposition": contentDisposition(request, filename),
        "Cache-Control": "no-store",
      },
    });
  } catch (err) {
    console.error("[download]", err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Erro" },
      { status: 500 },
    );
  }
}
