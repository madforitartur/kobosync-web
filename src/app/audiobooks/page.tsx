"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, ChevronRight, Loader2, Pause, Play, RotateCcw, RotateCw, Search } from "lucide-react";
import { FormatSwitch, type Format } from "@/components/library/FormatSwitch";
import { AudiobookIcon } from "@/components/AudiobookIcon";
import { groupStories, type Story } from "@/lib/audiobook-groups";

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

type Bridge = { audioPlaying?: (title: string) => void; audioStopped?: () => void };
const bridge = (): Bridge | undefined => (window as unknown as { KoboAndroid?: Bridge }).KoboAndroid;

function setMediaSession(meta: { title: string; artist: string; image: string | null }, h: { play: () => void; pause: () => void; back: () => void; forward: () => void; next: (() => void) | null; prev: (() => void) | null }) {
  const ms = navigator.mediaSession;
  ms.setActionHandler("nexttrack", h.next);
  ms.setActionHandler("previoustrack", h.prev);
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
  const [current, setCurrent] = useState<Episode | null>(null);
  const [playing, setPlaying] = useState(false);
  const [time, setTime] = useState(0);
  const [dur, setDur] = useState(0);
  const [rate, setRate] = useState(1);
  const audio = useRef<HTMLAudioElement>(null);
  const [storyKey, setStoryKey] = useState<string | null>(null);
  // A história aberta vive no #endereço: o botão/gesto de voltar fecha-a sem sair da página.
  useEffect(() => {
    const read = () => setStoryKey(decodeURIComponent(window.location.hash.slice(1)) || null);
    read();
    window.addEventListener("hashchange", read);
    return () => window.removeEventListener("hashchange", read);
  }, []);
  const stories = useMemo(() => groupStories(show?.episodes ?? []), [show]);
  const story: Story | null = storyKey ? stories.find((x) => x.key === storyKey) ?? null : null;

  const load = useCallback(() => {
    setError(null);
    fetch("/api/audiobooks").then(async (r) => {
      if (!r.ok) throw new Error();
      setShow((await r.json()) as Show);
    }).catch(() => setError("Não foi possível carregar os audiobooks. Tenta novamente daqui a pouco."));
  }, []);
  useEffect(load, [load]);

  const terms = fold(q).split(/\s+/).filter(Boolean);
  const storyList = useMemo(() => stories.filter((x) => terms.every((t) => fold(x.title).includes(t))), [stories, q]); // eslint-disable-line react-hooks/exhaustive-deps
  const list = useMemo(() => (story ? story.episodes.filter((e) => terms.every((t) => fold(`${e.title} ${e.description}`).includes(t))) : []), [story, q]); // eslint-disable-line react-hooks/exhaustive-deps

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
  const epsOfCurrent = current ? stories.find((x) => x.episodes.some((e) => e.id === current.id))?.episodes ?? [] : [];
  const curIdx = current ? epsOfCurrent.findIndex((x) => x.id === current.id) : -1;
  const hasNext = curIdx >= 0 && curIdx < epsOfCurrent.length - 1;
  const hasPrev = curIdx > 0;
  function playPrev() { if (hasPrev) play(epsOfCurrent[curIdx - 1]); }
  function playNext() {
    if (!current) return;
    const eps = stories.find((x) => x.episodes.some((e) => e.id === current.id))?.episodes ?? [];
    const i = eps.findIndex((x) => x.id === current.id);
    if (i >= 0 && i < eps.length - 1) play(eps[i + 1]);
  }
  function seek(delta: number) { const a = audio.current; if (a) a.currentTime = Math.max(0, Math.min(a.duration || 1e9, a.currentTime + delta)); }

  useEffect(() => {
    if (!current || !("mediaSession" in navigator)) return;
    setMediaSession(
      { title: current.title, artist: show?.title ?? "Audiobooks", image: current.image ?? show?.image ?? null },
      { play: () => void audio.current?.play(), pause: () => audio.current?.pause(), back: () => seek(-15), forward: () => seek(30), next: hasNext ? () => playNext() : null, prev: hasPrev ? () => playPrev() : null },
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [current, show, hasNext, hasPrev]);

  // Estado no ecrã de bloqueio e, na app Android, serviço em primeiro plano: o som continua com o telemóvel bloqueado.
  useEffect(() => {
    if ("mediaSession" in navigator) navigator.mediaSession.playbackState = playing ? "playing" : current ? "paused" : "none";
    if (playing && current) bridge()?.audioPlaying?.(current.title); else bridge()?.audioStopped?.();
  }, [playing, current]);
  useEffect(() => () => bridge()?.audioStopped?.(), []);
  useEffect(() => {
    if (!("mediaSession" in navigator) || !dur || !isFinite(dur)) return;
    try { navigator.mediaSession.setPositionState({ duration: dur, position: Math.min(time, dur), playbackRate: rate }); } catch { /* não suportado */ }
  }, [Math.floor(time / 5), dur, rate]); // eslint-disable-line react-hooks/exhaustive-deps

  const goFormat = (f: Format) => router.push(`/?formato=${f}`);
  const cover = (e: Episode) => e.image ?? show?.image ?? null;

  return (
    <main className="mx-auto min-h-screen max-w-2xl px-5 pt-[calc(1.5rem+env(safe-area-inset-top))]" style={{ paddingBottom: current ? "9rem" : "5rem" }}>
      <div className="mb-4 flex items-center justify-between gap-3">
        {story || storyKey ? (
          <button onClick={() => window.history.length > 1 ? window.history.back() : (window.location.hash = "")} className="inline-flex items-center gap-2 text-sm font-semibold text-primary"><ArrowLeft size={18} /> Audiobooks</button>
        ) : (
          <Link href="/" className="inline-flex items-center gap-2 text-sm font-semibold text-primary"><ArrowLeft size={18} /> Biblioteca</Link>
        )}
        <FormatSwitch value={null} onChange={goFormat} audio compact />
      </div>

      <header className="mb-5 flex items-center gap-4">
        {story?.image ? <img src={story.image} alt="" className="h-20 w-20 shrink-0 rounded-[22px] object-cover shadow-lg" /> : <AudiobookIcon size={80} />}
        <div className="min-w-0">
          <h1 className="font-display-lg text-3xl font-bold text-primary">{story ? story.title : "Audiobooks"}</h1>
          <p className="mt-1 text-sm text-on-surface-variant">
            {story ? `${story.episodes.length} ${story.episodes.length === 1 ? "episódio" : "episódios"}${story.duration ? ` · ${fmt(story.duration)}` : ""}` : show ? `${stories.length} histórias · ${show.episodes.length} episódios` : "Livros para ouvir"}
          </p>
        </div>
      </header>

      <div className="relative mb-4">
        <Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-outline" />
        <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={story ? "Pesquisar episódios" : "Pesquisar audiobooks"} aria-label="Pesquisar audiobooks"
          className="w-full rounded-full border border-outline-variant bg-surface py-2.5 pl-9 pr-4 text-sm" />
      </div>

      {error && (
        <div role="alert" className="rounded-xl border border-outline-variant p-4 text-sm">
          <p className="font-semibold text-error">{error}</p>
          <button onClick={load} className="mt-3 rounded-lg border border-primary px-4 py-2 text-sm font-bold text-primary">Tentar novamente</button>
        </div>
      )}
      {!show && !error && <p className="flex items-center gap-2 text-sm text-on-surface-variant"><Loader2 size={16} className="animate-spin" /> A carregar audiobooks…</p>}

      {show && !story && (
        <ul className="space-y-3">
          {storyList.map((st) => (
            <li key={st.key}>
              <button onClick={() => { setQ(""); window.location.hash = encodeURIComponent(st.key); window.scrollTo({ top: 0 }); }} aria-label={`Abrir ${st.title}`}
                className="flex w-full items-center gap-3 rounded-xl border border-outline-variant p-3 text-left active:bg-surface-container-low">
                {st.image ? <img src={st.image} alt="" loading="lazy" decoding="async" className="h-16 w-16 shrink-0 rounded-lg object-cover" /> : <AudiobookIcon size={64} />}
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-base font-bold">{st.title}</span>
                  <span className="block text-xs text-on-surface-variant">{st.episodes.length} {st.episodes.length === 1 ? "episódio" : "episódios"}{st.duration ? ` · ${fmt(st.duration)}` : ""}</span>
                </span>
                <ChevronRight size={20} className="shrink-0 text-outline" />
              </button>
            </li>
          ))}
          {storyList.length === 0 && <li className="rounded-xl border border-outline-variant p-4 text-sm text-on-surface-variant">Nenhum audiobook corresponde à pesquisa.</li>}
        </ul>
      )}

      {show && storyKey && !story && <p className="rounded-xl border border-outline-variant p-4 text-sm text-on-surface-variant">Esta história já não está disponível.</p>}

      {story && (
        <ol className="space-y-3">
          {list.map((e) => {
            const active = current?.id === e.id;
            const n = story.episodes.indexOf(e) + 1;
            return (
              <li key={e.id} className={`flex items-center gap-3 rounded-xl border p-3 ${active ? "border-primary bg-primary/5" : "border-outline-variant"}`}>
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-surface-container text-sm font-bold text-primary">{n}</span>
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-bold">{e.title}</p>
                  <p className="text-xs text-on-surface-variant">{fmt(e.duration)}</p>
                </div>
                <button onClick={() => play(e)} aria-label={`${active && playing ? "Pausa" : "Ouvir"}: ${e.title}`}
                  className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-primary text-on-primary">
                  {active && playing ? <Pause size={18} /> : <Play size={18} className="translate-x-px" />}
                </button>
              </li>
            );
          })}
          {list.length === 0 && <li className="rounded-xl border border-outline-variant p-4 text-sm text-on-surface-variant">Nenhum episódio corresponde à pesquisa.</li>}
        </ol>
      )}

      <audio ref={audio} preload="none" playsInline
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
