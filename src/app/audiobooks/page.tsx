"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, Headphones, Loader2, Pause, Play, RotateCcw, RotateCw, Search } from "lucide-react";
import { FormatSwitch, type Format } from "@/components/library/FormatSwitch";

type Episode = { id: string; title: string; description: string; audio: string; duration: number | null; published: string | null; image: string | null };
type Show = { title: string; description: string; image: string | null; link: string; episodes: Episode[] };

const POS_KEY = "kobosync:audio-pos";
const fold = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
function fmt(sec: number | null | undefined) {
  if (!sec || !isFinite(sec)) return "";
  const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = Math.floor(sec % 60);
  return h ? `${h}h ${String(m).padStart(2, "0")}m` : m ? `${m} min` : `${s}s`;
}
function clock(sec: number) {
  const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = Math.floor(sec % 60);
  return `${h ? `${h}:${String(m).padStart(2, "0")}` : m}:${String(s).padStart(2, "0")}`;
}
function loadPos(): Record<string, number> { try { return JSON.parse(localStorage.getItem(POS_KEY) || "{}"); } catch { return {}; } }
function savePos(id: string, t: number) { try { const p = loadPos(); p[id] = t; localStorage.setItem(POS_KEY, JSON.stringify(p)); } catch { /* sem armazenamento */ } }

function setMediaSession(meta: { title: string; artist: string; image: string | null }, h: { play: () => void; pause: () => void; back: () => void; forward: () => void }) {
  const ms = navigator.mediaSession;
  ms.metadata = new MediaMetadata({ title: meta.title, artist: meta.artist, artwork: meta.image ? [{ src: meta.image }] : [] });
  ms.setActionHandler("play", h.play);
  ms.setActionHandler("pause", h.pause);
  ms.setActionHandler("seekbackward", h.back);
  ms.setActionHandler("seekforward", h.forward);
}

export default function AudiobooksPage() {
  const router = useRouter();
  const [show, setShow] = useState<Show | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [q, setQ] = useState("");
  const [limit, setLimit] = useState(40);
  const [current, setCurrent] = useState<Episode | null>(null);
  const [playing, setPlaying] = useState(false);
  const [time, setTime] = useState(0);
  const [dur, setDur] = useState(0);
  const [rate, setRate] = useState(1);
  const audio = useRef<HTMLAudioElement>(null);

  const load = useCallback(() => {
    setError(null);
    fetch("/api/audiobooks").then(async (r) => {
      if (!r.ok) throw new Error();
      setShow((await r.json()) as Show);
    }).catch(() => setError("Não foi possível carregar os audiobooks. Tenta novamente daqui a pouco."));
  }, []);
  useEffect(load, [load]);

  const list = useMemo(() => {
    const terms = fold(q).split(/\s+/).filter(Boolean);
    return (show?.episodes ?? []).filter((e) => terms.every((t) => fold(`${e.title} ${e.description}`).includes(t)));
  }, [show, q]);

  function play(e: Episode) {
    const a = audio.current;
    if (!a) return;
    if (current?.id === e.id) { if (a.paused) void a.play(); else a.pause(); return; }
    setCurrent(e);
    setTime(0); setDur(e.duration ?? 0);
    a.src = e.audio;
    a.playbackRate = rate;
    a.currentTime = 0;
    const start = loadPos()[e.id] ?? 0;
    a.onloadedmetadata = () => { if (start > 5 && start < a.duration - 5) a.currentTime = start; };
    void a.play().catch(() => {});
  }
  function playNext() {
    if (!current) return;
    const i = (show?.episodes ?? []).findIndex((x) => x.id === current.id);
    const next = i > 0 ? show!.episodes[i - 1] : null; // o feed vem do mais recente para o mais antigo: o seguinte é o anterior na lista
    if (next) play(next);
  }
  function seek(delta: number) { const a = audio.current; if (a) a.currentTime = Math.max(0, Math.min(a.duration || 1e9, a.currentTime + delta)); }

  useEffect(() => {
    if (!current || !("mediaSession" in navigator)) return;
    setMediaSession(
      { title: current.title, artist: show?.title ?? "Audiobooks", image: current.image ?? show?.image ?? null },
      { play: () => void audio.current?.play(), pause: () => audio.current?.pause(), back: () => seek(-15), forward: () => seek(30) },
    );
  }, [current, show]);

  const goFormat = (f: Format) => router.push(`/?formato=${f}`);
  const cover = (e: Episode) => e.image ?? show?.image ?? null;

  return (
    <main className="mx-auto min-h-screen max-w-2xl px-5 pt-[calc(1.5rem+env(safe-area-inset-top))]" style={{ paddingBottom: current ? "9rem" : "5rem" }}>
      <div className="mb-4 flex items-center justify-between gap-3">
        <Link href="/" className="inline-flex items-center gap-2 text-sm font-semibold text-primary"><ArrowLeft size={18} /> Biblioteca</Link>
        <FormatSwitch value={null} onChange={goFormat} audio compact />
      </div>

      <header className="mb-5 flex items-center gap-4">
        {show?.image ? <img src={show.image} alt="" className="h-20 w-20 shrink-0 rounded-xl object-cover" /> : <span className="flex h-20 w-20 shrink-0 items-center justify-center rounded-xl bg-surface-container text-primary"><Headphones size={32} /></span>}
        <div className="min-w-0">
          <h1 className="font-display-lg text-3xl font-bold text-primary">Audiobooks</h1>
          <p className="mt-1 text-sm text-on-surface-variant">{show ? `${show.title} · ${show.episodes.length} episódios` : "Livros para ouvir"}</p>
        </div>
      </header>

      <div className="relative mb-4">
        <Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-outline" />
        <input type="search" value={q} onChange={(e) => { setQ(e.target.value); setLimit(40); }} placeholder="Pesquisar audiobooks" aria-label="Pesquisar audiobooks"
          className="w-full rounded-full border border-outline-variant bg-surface py-2.5 pl-9 pr-4 text-sm" />
      </div>

      {error && (
        <div role="alert" className="rounded-xl border border-outline-variant p-4 text-sm">
          <p className="font-semibold text-error">{error}</p>
          <button onClick={load} className="mt-3 rounded-lg border border-primary px-4 py-2 text-sm font-bold text-primary">Tentar novamente</button>
        </div>
      )}
      {!show && !error && <p className="flex items-center gap-2 text-sm text-on-surface-variant"><Loader2 size={16} className="animate-spin" /> A carregar audiobooks…</p>}

      {show && (
        <ul className="space-y-3">
          {list.slice(0, limit).map((e) => {
            const active = current?.id === e.id;
            return (
              <li key={e.id} className={`flex items-center gap-3 rounded-xl border p-3 ${active ? "border-primary bg-primary/5" : "border-outline-variant"}`}>
                {cover(e) ? <img src={cover(e)!} alt="" loading="lazy" decoding="async" className="h-14 w-14 shrink-0 rounded-lg object-cover" /> : <span className="h-14 w-14 shrink-0 rounded-lg bg-surface-container" />}
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-bold">{e.title}</p>
                  <p className="text-xs text-on-surface-variant">{[e.published ? new Date(e.published).toLocaleDateString("pt-PT") : null, fmt(e.duration)].filter(Boolean).join(" · ")}</p>
                  {e.description && <p className="mt-0.5 line-clamp-2 text-xs text-on-surface-variant">{e.description}</p>}
                </div>
                <button onClick={() => play(e)} aria-label={`${active && playing ? "Pausa" : "Ouvir"}: ${e.title}`}
                  className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-primary text-on-primary">
                  {active && playing ? <Pause size={18} /> : <Play size={18} className="translate-x-px" />}
                </button>
              </li>
            );
          })}
          {list.length === 0 && <li className="rounded-xl border border-outline-variant p-4 text-sm text-on-surface-variant">Nenhum audiobook corresponde à pesquisa.</li>}
        </ul>
      )}
      {list.length > limit && <button onClick={() => setLimit((n) => n + 40)} className="mt-4 w-full rounded-lg border border-outline-variant px-4 py-2.5 text-sm font-bold text-primary">Mostrar mais ({list.length - limit})</button>}

      <audio ref={audio} preload="none"
        onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)}
        onTimeUpdate={(ev) => { const a = ev.currentTarget; setTime(a.currentTime); if (current && Math.floor(a.currentTime) % 5 === 0) savePos(current.id, a.currentTime); }}
        onLoadedMetadata={(ev) => setDur(ev.currentTarget.duration)}
        onEnded={() => { if (current) savePos(current.id, 0); playNext(); }} />

      {current && (
        <div className="fixed inset-x-0 bottom-0 z-40 border-t border-outline-variant bg-background/95 px-4 pt-3 backdrop-blur-xl" style={{ paddingBottom: "calc(0.75rem + env(safe-area-inset-bottom))" }}>
          <div className="mx-auto max-w-2xl">
            <p className="truncate text-sm font-bold">{current.title}</p>
            <input type="range" aria-label="Posição" min={0} max={Math.max(dur, 1)} step={1} value={Math.min(time, dur || time)} onChange={(ev) => { if (audio.current) audio.current.currentTime = Number(ev.target.value); }} className="my-1 w-full" />
            <div className="flex items-center justify-between">
              <span className="w-24 text-xs tabular-nums text-on-surface-variant">{clock(time)} / {dur ? clock(dur) : "--:--"}</span>
              <div className="flex items-center gap-3">
                <button aria-label="Recuar 15 segundos" onClick={() => seek(-15)} className="p-2"><RotateCcw size={22} /></button>
                <button aria-label={playing ? "Pausa" : "Reproduzir"} onClick={() => play(current)} className="flex h-12 w-12 items-center justify-center rounded-full bg-primary text-on-primary">{playing ? <Pause size={22} /> : <Play size={22} className="translate-x-px" />}</button>
                <button aria-label="Avançar 30 segundos" onClick={() => seek(30)} className="p-2"><RotateCw size={22} /></button>
              </div>
              <button aria-label="Velocidade" onClick={() => { const r = rate >= 2 ? 0.75 : rate === 0.75 ? 1 : rate === 1 ? 1.25 : rate === 1.25 ? 1.5 : 2; setRate(r); if (audio.current) audio.current.playbackRate = r; }} className="w-24 text-right text-sm font-bold text-primary">{rate}×</button>
            </div>
          </div>
        </div>
      )}
    </main>
  );
}
