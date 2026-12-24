"use client";

import { useState } from "react";
import { ExternalLink, Link2, Loader2 } from "lucide-react";

type Props = { ids: string[]; disabled?: boolean };

/** Gera um link que descarrega os livros num ZIP diretamente no browser (útil no telemóvel, onde o ZIP local falha). */
export function ZipLinkButton({ ids, disabled }: Props) {
  const [busy, setBusy] = useState(false);
  const [url, setUrl] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  async function create() {
    setBusy(true);
    setMsg(null);
    try {
      const res = await fetch("/api/share/zip", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ids: ids.slice(0, 20) }) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const d = (await res.json()) as { url: string; count: number; days: number };
      setUrl(d.url);
      let text = `Link criado (${d.count} livro${d.count !== 1 ? "s" : ""}, válido ${d.days} dias).`;
      try { await navigator.clipboard.writeText(d.url); text += " Copiado."; } catch { /* sem permissão: o link fica visível */ }
      setMsg({ ok: true, text });
    } catch {
      setMsg({ ok: false, text: "Não foi possível criar o link." });
    } finally {
      setBusy(false);
    }
  }

  async function share() {
    if (!url) return;
    try { await navigator.share({ title: "Livros (ZIP)", url }); } catch { /* cancelado */ }
  }

  return (
    <div className="space-y-2">
      <button disabled={busy || disabled || ids.length === 0} onClick={create}
        className="flex w-full items-center justify-center gap-2 rounded-lg border border-outline-variant px-4 py-2.5 font-bold disabled:opacity-50">
        {busy ? <Loader2 size={16} className="animate-spin" /> : <Link2 size={16} />} Gerar link de descarga em ZIP
      </button>
      <p className="text-xs text-on-surface-variant">Cria um link que descarrega todos os livros num ZIP diretamente no browser, sem conta. Abre-o no telemóvel ou envia-o a alguém.</p>
      {msg && <p role={msg.ok ? "status" : "alert"} className={`text-xs font-semibold ${msg.ok ? "text-primary" : "text-error"}`}>{msg.text}</p>}
      {url && (
        <div className="space-y-2">
          <input readOnly value={url} aria-label="Link de descarga em ZIP" onFocus={(e) => e.currentTarget.select()} className="w-full rounded-lg border border-outline-variant bg-surface px-3 py-2 text-xs" />
          <div className="flex gap-2">
            <a href={url} target="_blank" rel="noopener" className="flex flex-1 items-center justify-center gap-2 rounded-lg bg-primary px-3 py-2 text-sm font-bold text-on-primary"><ExternalLink size={15} /> Descarregar agora</a>
            {typeof navigator !== "undefined" && typeof navigator.share === "function" && (
              <button onClick={share} className="rounded-lg border border-primary px-3 py-2 text-sm font-bold text-primary">Partilhar</button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
