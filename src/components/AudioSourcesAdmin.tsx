"use client";

import { useCallback, useEffect, useState } from "react";
import { Globe, Headphones, Loader2, Plus, Trash2 } from "lucide-react";

type Source = { url: string; label?: string };

const field = "w-full rounded-lg border border-outline-variant bg-background px-3 py-2.5 text-base outline-none focus:border-primary";

/** Administrador: páginas onde a app procura mais audiobooks (feed RSS, <audio> ou ligações para mp3/m4a). */
export function AudioSourcesAdmin() {
  const [sources, setSources] = useState<Source[] | null>(null);
  const [url, setUrl] = useState("");
  const [label, setLabel] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const load = useCallback(() => {
    fetch("/api/audiobooks/sources", { cache: "no-store" }).then((r) => (r.ok ? r.json() : null)).then((d) => setSources(d?.sources ?? [])).catch(() => setSources([]));
  }, []);
  useEffect(load, [load]);

  async function add(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setMsg(null);
    try {
      const r = await fetch("/api/audiobooks/sources", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ url, label }) });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d.error ?? "Erro");
      setSources(d.sources); setUrl(""); setLabel("");
      setMsg({ ok: true, text: `Página adicionada: ${d.found} ${d.found === 1 ? "audiobook encontrado" : "audiobooks encontrados"}.` });
    } catch (err) {
      setMsg({ ok: false, text: err instanceof Error ? err.message : "Erro" });
    } finally { setBusy(false); }
  }
  async function remove(u: string) {
    if (!confirm("Deixar de procurar audiobooks nesta página?")) return;
    setBusy(true);
    const r = await fetch(`/api/audiobooks/sources?url=${encodeURIComponent(u)}`, { method: "DELETE" }).then((x) => x.json()).catch(() => null);
    if (r?.sources) setSources(r.sources);
    setBusy(false);
  }

  return (
    <section className="mt-6 rounded-2xl border border-outline-variant p-5">
      <h2 className="flex items-center gap-2 text-xs font-bold uppercase tracking-widest text-on-surface-variant"><Headphones size={15} /> Fontes de audiobooks</h2>
      <p className="mt-1 text-sm text-on-surface-variant">
        Além de &ldquo;Livros para Ouvir&rdquo;, a app procura audiobooks nestas páginas: um feed RSS de podcast, ou uma página com leitores de áudio ou ligações para ficheiros mp3/m4a. Só a página é lida; os ficheiros ouvem-se diretamente da origem. Usa apenas conteúdo que tenhas direito a ouvir.
      </p>
      <ul className="mt-4 space-y-2">
        {sources === null && <li className="flex items-center gap-2 text-sm text-on-surface-variant"><Loader2 size={14} className="animate-spin" /> A carregar…</li>}
        {sources?.map((s) => (
          <li key={s.url} className="flex items-center gap-3 rounded-xl border border-outline-variant p-3">
            <Globe size={18} className="shrink-0 text-primary" />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-bold">{s.label || new URL(s.url).hostname}</span>
              <span className="block truncate text-xs text-on-surface-variant">{s.url}</span>
            </span>
            <button aria-label={`Remover ${s.label || s.url}`} disabled={busy} onClick={() => remove(s.url)} className="rounded-lg p-2 text-error hover:bg-surface-container"><Trash2 size={17} /></button>
          </li>
        ))}
        {sources?.length === 0 && <li className="text-sm text-on-surface-variant">Ainda não há páginas extra.</li>}
      </ul>
      <form className="mt-4 space-y-2 border-t border-outline-variant pt-4" onSubmit={add}>
        <p className="flex items-center gap-2 text-sm font-bold text-on-surface-variant"><Plus size={16} /> Adicionar página</p>
        <input className={field} type="url" placeholder="https://exemplo.pt/audiolivros" value={url} onChange={(e) => setUrl(e.target.value)} aria-label="Endereço da página de audiobooks" />
        <input className={field} maxLength={40} placeholder="Nome (opcional)" value={label} onChange={(e) => setLabel(e.target.value)} aria-label="Nome da página de audiobooks" />
        <button disabled={busy || url.trim().length < 8} className="inline-flex items-center justify-center gap-2 rounded-lg bg-primary px-3.5 py-2 text-sm font-bold text-on-primary disabled:opacity-50">
          {busy ? <Loader2 size={16} className="animate-spin" /> : <Plus size={16} />} Adicionar e procurar
        </button>
        {msg && <p role={msg.ok ? "status" : "alert"} className={`text-sm font-semibold ${msg.ok ? "text-primary" : "text-error"}`}>{msg.text}</p>}
      </form>
    </section>
  );
}
