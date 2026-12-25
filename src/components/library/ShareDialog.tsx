"use client";

import { useEffect, useState } from "react";
import { Download, ExternalLink, Link2, Loader2 } from "lucide-react";
import { BookFileButton, isIosStandalone } from "./BookFileButton";
import { Modal } from "./Modal";
import { ZipLinkButton } from "./ZipLinkButton";
import { SHARE_MAX_FILES, downloadZip } from "@/lib/kobo-export";
import type { Book } from "@/types/library";

type Props = { open: boolean; onClose: () => void; touch: boolean; books: Book[]; total: number; onDone: (message: string, type: "success" | "info" | "error") => void };


/** Partilha os livros selecionados pelo menu de partilha do sistema (WhatsApp, e-mail, Telegram, …). */
export function ShareDialog({ open, onClose, touch, books, total, onDone }: Props) {
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const list = books.slice(0, SHARE_MAX_FILES);

  // Cria o link logo que o diálogo abre; o botão é um link verdadeiro. No iPhone o toque direto num link
  // nunca é bloqueado (abrir janelas depois de um pedido assíncrono é).
  const key = list.map((b) => b.id).join(",");
  const [dl, setDl] = useState<{ key: string; url: string } | null>(null);
  const [dlError, setDlError] = useState(false);
  useEffect(() => {
    if (!open || !key) return;
    let alive = true;
    setDlError(false);
    const ids = key.split(",");
    const req = ids.length === 1
      ? fetch("/api/share/links", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ids }) }).then(async (r) => { if (!r.ok) throw new Error(); return ((await r.json()) as { links: { url: string }[] }).links[0].url; })
      : fetch("/api/share/zip", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ids }) }).then(async (r) => { if (!r.ok) throw new Error(); return ((await r.json()) as { url: string }).url; });
    req.then((url) => alive && setDl({ key, url })).catch(() => alive && setDlError(true));
    return () => { alive = false; };
  }, [open, key]);
  const dlUrl = dl?.key === key ? dl.url : null;

  /** Partilha links temporários (sempre permitido pelo sistema; o WhatsApp abre-os como texto). */
  async function shareLinks() {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/share/links", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ids: list.map((b) => b.id) }) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const { links, days } = (await res.json()) as { links: { title: string; url: string }[]; days: number };
      const text = `${links.map((l) => `${l.title}\n${l.url}`).join("\n\n")}\n\n(links válidos ${days} dias)`;
      if (typeof navigator.share === "function") {
        try { await navigator.share({ title: "Livros", text }); onDone("Links partilhados.", "success"); onClose(); return; }
        catch (e) { if (e instanceof Error && e.name === "AbortError") return; }
      }
      await navigator.clipboard.writeText(text);
      onDone("Links copiados. Cola-os na conversa.", "success");
      onClose();
    } catch {
      setError("Não foi possível criar os links.");
    } finally {
      setBusy(false);
    }
  }

  async function zip() {
    setBusy(true);
    try { const r = await downloadZip(list, () => {}); onDone(`${r.sent.length} livros incluídos no ZIP.`, "info"); onClose(); }
    catch { setError("Não foi possível criar o ZIP."); }
    finally { setBusy(false); }
  }

  return (
    <Modal open={open} onClose={onClose} title="Partilhar livros" touch={touch}>
      <div className="space-y-4 px-5 pb-5 text-sm">
        <p className="text-on-surface-variant">
          Envia os EPUBs a amigos pelo WhatsApp, e-mail, Telegram ou qualquer outra app. {total} {total === 1 ? "livro selecionado" : "livros selecionados"}.
        </p>
        {total > SHARE_MAX_FILES && <p role="status" className="font-semibold text-primary">Só os primeiros {SHARE_MAX_FILES} livros são partilhados de cada vez.</p>}

        {error && <p role="alert" className="font-semibold text-error">{error}</p>}

        {isIosStandalone() ? (
          <BookFileButton books={list} href={dlUrl ?? "#"} onDone={() => onDone("Folha de partilha aberta.", "success")}
            className="flex w-full items-center justify-center gap-2 rounded-lg border border-primary px-4 py-2.5 font-bold text-primary">
            <ExternalLink size={16} /> Partilhar ficheiro
          </BookFileButton>
        ) : dlUrl ? (
            <a href={dlUrl} target="_blank" rel="noopener" onClick={() => onDone("Link de descarga aberto.", "success")}
              className="flex w-full items-center justify-center gap-2 rounded-lg border border-primary px-4 py-2.5 font-bold text-primary">
              <ExternalLink size={16} /> Partilhar ficheiro (abrir link de descarga)
            </a>
        ) : (
            <button disabled className="flex w-full items-center justify-center gap-2 rounded-lg border border-primary px-4 py-2.5 font-bold text-primary opacity-60">
              {dlError ? <ExternalLink size={16} /> : <Loader2 size={16} className="animate-spin" />} {dlError ? "Não foi possível criar o link" : "A preparar o link de descarga…"}
            </button>
        )}
        <button disabled={busy || list.length === 0} onClick={shareLinks} className="flex w-full items-center justify-center gap-2 rounded-lg bg-primary px-4 py-2.5 font-bold text-on-primary disabled:opacity-50">
          <Link2 size={16} /> Partilhar link (WhatsApp, 7 dias)
        </button>
        <p className="-mt-2 text-xs text-on-surface-variant">Quem receber o link descarrega o EPUB sem precisar de conta. Recomendado no Android, onde o Chrome não deixa partilhar o ficheiro EPUB diretamente.</p>
        <button disabled={busy || list.length === 0} onClick={zip} className="flex w-full items-center justify-center gap-2 rounded-lg border border-outline-variant px-4 py-2.5 font-bold disabled:opacity-50">
          <Download size={16} /> Descarregar em ZIP
        </button>
        <ZipLinkButton ids={list.map((b) => b.id)} disabled={busy} />
      </div>
    </Modal>
  );
}
