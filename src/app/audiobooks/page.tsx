"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, ChevronRight, Loader2, Pause, Play, RotateCcw, RotateCw, Search } from "lucide-react";
import { FormatSwitch, type Format } from "@/components/library/FormatSwitch";
import { AudiobookIcon } from "@/components/AudiobookIcon";
import { groupStories, type Story } from "@/lib/audiobook-groups";
import { AUDIO_EVENT, getAudioProgress, importNativePositions, isFinished, saveAudioProgress, type AudioProgMap } from "@/lib/audio-progress";

type Episode = { id: string; title: string; description: string; audio: string; duration: number | null; published: string | null; image: string | null };
type Show = { title: string; description: string; image: string | null; link: string; episodes: Episode[] };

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
type Bridge = {
  audioAvailable?: () => boolean; audioLoad?: (json: string) => void; audioToggle?: () => void; audioPause?: () => void;
  audioSeekTo?: (ms: number) => void; audioSeekBy?: (ms: number) => void; audioNext?: () => void; audioPrev?: () => void;
  audioSetSpeed?: (s: number) => void; audioState?: () => string; audioSavedPositions?: () => string;
};
const bridge = (): Bridge | undefined => (window as unknown as { KoboAndroid?: Bridge }).KoboAndroid;
/** Na app Android o som passa pelo leitor nativo (continua com o ecrã bloqueado). */
const nativeOn = (): Bridge | null => { try { const b = bridge(); return b?.audioAvailable?.() ? b : null; } catch { return null; } };
type NativeState = { empty?: boolean; id?: string; playing?: boolean; pos?: number; dur?: number; speed?: number };

const ev0 = (a: HTMLAudioElement | null) => a?.duration || 0;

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
  const [prog, setProg] = useState<AudioProgMap>({});
  const lastSave = useRef(0);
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

  const metaOf = useCallback((id: string) => {
    for (const st of stories) {
      const i = st.episodes.findIndex((e) => e.id === id);
      if (i >= 0) { const e = st.episodes[i]; return { title: e.title, story: st.key, storyTitle: st.title, n: i + 1, image: e.image ?? st.image ?? show?.image ?? null }; }
    }
    return null;
  }, [stories, show]);

  // Posições de audição: leitura inicial, alterações (incluindo as vindas de outro aparelho) e as guardadas pelo leitor nativo.
  useEffect(() => {
    const read = () => setProg(getAudioProgress());
    read();
    window.addEventListener(AUDIO_EVENT, read);
    window.addEventListener("kobosync:remote-applied", read);
    return () => { window.removeEventListener(AUDIO_EVENT, read); window.removeEventListener("kobosync:remote-applied", read); };
  }, []);
  useEffect(() => {
    const b = nativeOn();
    if (!b || !stories.length) return;
    try { importNativePositions(JSON.parse(b.audioSavedPositions?.() || "{}"), metaOf); } catch { /* sem posições nativas */ }
  }, [stories, metaOf]);

  const record = useCallback((e: Episode, pos: number, d: number, done = false) => {
    const m = metaOf(e.id);
    if (!m) return;
    saveAudioProgress(e.id, { ...m, pos: Math.round(pos), dur: Math.round(d || e.duration || 0), done });
  }, [metaOf]);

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
    const nb = nativeOn();
    if (nb) {
      if (current?.id === e.id) { nb.audioToggle?.(); return; }
      const st = stories.find((x) => x.episodes.some((y) => y.id === e.id));
      const eps = st?.episodes ?? [e];
      const from = Math.max(0, eps.findIndex((y) => y.id === e.id));
      const saved = getAudioProgress();
      const startOf = (y: Episode) => { const p = saved[y.id]; return p && !isFinished(p) && p.pos > 5 ? Math.round(p.pos * 1000) : 0; };
      const items = eps.slice(from).map((y) => ({ id: y.id, title: y.title, artist: st?.title ?? show?.title ?? "Audiobooks", image: y.image ?? st?.image ?? show?.image ?? null, url: y.audio, startMs: startOf(y) }));
      setCurrent(e); setTime(startOf(e) / 1000); setDur(e.duration ?? 0); setPlaying(true);
      nb.audioLoad?.(JSON.stringify({ items, index: 0, startMs: items[0].startMs }));
      nb.audioSetSpeed?.(rate);
      return;
    }
    const a = audio.current;
    if (!a) return;
    if (current?.id === e.id) { if (a.paused) void a.play(); else a.pause(); return; }
    if (current) record(current, a.currentTime, a.duration);
    setCurrent(e);
    const p = getAudioProgress()[e.id];
    const start = p && !isFinished(p) ? p.pos : 0;
    setTime(start); setDur(e.duration ?? 0);
    a.src = e.audio;
    a.playbackRate = rate;
    a.currentTime = 0;
    a.onloadedmetadata = () => { if (start > 5 && start < a.duration - 5) a.currentTime = start; };
    void a.play().catch(() => {});
  }
  const epsOfCurrent = current ? stories.find((x) => x.episodes.some((e) => e.id === current.id))?.episodes ?? [] : [];
  const curIdx = current ? epsOfCurrent.findIndex((x) => x.id === current.id) : -1;
  const hasNext = curIdx >= 0 && curIdx < epsOfCurrent.length - 1;
  const hasPrev = curIdx > 0;
  function playPrev() { const nb = nativeOn(); if (nb) { nb.audioPrev?.(); return; } if (hasPrev) play(epsOfCurrent[curIdx - 1]); }
  function playNext() {
    const nb = nativeOn();
    if (nb) { nb.audioNext?.(); return; }
    if (hasNext) play(epsOfCurrent[curIdx + 1]);
  }
  function seek(delta: number) {
    const nb = nativeOn();
    if (nb) { nb.audioSeekBy?.(delta * 1000); return; }
    const a = audio.current; if (a) a.currentTime = Math.max(0, Math.min(a.duration || 1e9, a.currentTime + delta));
  }
  function seekTo(t: number) { const nb = nativeOn(); if (nb) { nb.audioSeekTo?.(t * 1000); setTime(t); return; } if (audio.current) audio.current.currentTime = t; }
  function setSpeed(r: number) { setRate(r); const nb = nativeOn(); if (nb) nb.audioSetSpeed?.(r); else if (audio.current) audio.current.playbackRate = r; }
  function togglePlay() { const nb = nativeOn(); if (nb) { nb.audioToggle?.(); return; } if (current) play(current); }

  // Leitor nativo: a página só espelha o estado (o som é do serviço Android, que sobrevive ao ecrã bloqueado).
  useEffect(() => {
    const nb = nativeOn();
    if (!nb || !stories.length) return;
    const all = stories.flatMap((x) => x.episodes);
    const tick = () => {
      let st: NativeState;
      try { st = JSON.parse(nb.audioState?.() || "{}"); } catch { return; }
      if (st.empty || !st.id) return;
      const ep = all.find((x) => x.id === st.id);
      if (!ep) return;
      setCurrent((c) => (c?.id === ep.id ? c : ep));
      setPlaying(!!st.playing);
      setTime((st.pos ?? 0) / 1000);
      setDur((st.dur ?? 0) / 1000 || ep.duration || 0);
      if (st.speed) setRate(st.speed);
      const now = Date.now();
      if (now - lastSave.current > 5000 || !st.playing) { lastSave.current = now; record(ep, (st.pos ?? 0) / 1000, (st.dur ?? 0) / 1000); }
    };
    tick();
    const t = setInterval(tick, 500);
    return () => clearInterval(t);
  }, [stories, record]);

  useEffect(() => {
    if (!current || !("mediaSession" in navigator) || nativeOn()) return;
    setMediaSession(
      { title: current.title, artist: show?.title ?? "Audiobooks", image: current.image ?? show?.image ?? null },
      { play: () => void audio.current?.play(), pause: () => audio.current?.pause(), back: () => seek(-15), forward: () => seek(30), next: hasNext ? () => playNext() : null, prev: hasPrev ? () => playPrev() : null },
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [current, show, hasNext, hasPrev]);

  useEffect(() => {
    if ("mediaSession" in navigator && !nativeOn()) navigator.mediaSession.playbackState = playing ? "playing" : current ? "paused" : "none";
  }, [playing, current]);
  useEffect(() => {
    if (!("mediaSession" in navigator) || nativeOn() || !dur || !isFinite(dur)) return;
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
                  {(() => { const n = st.episodes.filter((e) => prog[e.id] && (isFinished(prog[e.id]) || prog[e.id].pos > 5)).length; return n ? <span className="block text-xs font-semibold text-primary">{n} {n === 1 ? "episódio ouvido" : "episódios ouvidos"}</span> : null; })()}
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
            const pr = prog[e.id];
            const done = !!pr && isFinished(pr);
            const heard = pr && !done && pr.pos > 5 ? pr : null;
            const total = (pr?.dur || e.duration || 0);
            return (
              <li key={e.id} className={`flex items-center gap-3 rounded-xl border p-3 ${active ? "border-primary bg-primary/5" : "border-outline-variant"}`}>
                <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-sm font-bold ${done ? "bg-primary text-on-primary" : "bg-surface-container text-primary"}`}>{done ? "✓" : n}</span>
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-bold">{e.title}</p>
                  <p className="text-xs text-on-surface-variant">
                    {done ? `Ouvido · ${fmt(e.duration)}` : heard ? `Ouvido até ${clock(heard.pos)}${total ? ` de ${clock(total)}` : ""}` : fmt(e.duration)}
                  </p>
                  {heard && total > 0 && (
                    <div role="progressbar" aria-label="Progresso de audição" aria-valuenow={Math.round((heard.pos / total) * 100)} aria-valuemin={0} aria-valuemax={100} className="mt-1.5 h-1 overflow-hidden rounded-full bg-surface-container">
                      <div className="h-full rounded-full bg-primary" style={{ width: `${Math.min(100, (heard.pos / total) * 100)}%` }} />
                    </div>
                  )}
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
        onPlay={() => setPlaying(true)} onPause={(ev) => { setPlaying(false); if (current) record(current, ev.currentTarget.currentTime, ev.currentTarget.duration); }}
        onTimeUpdate={(ev) => { const a = ev.currentTarget; setTime(a.currentTime); const now = Date.now(); if (current && now - lastSave.current > 5000) { lastSave.current = now; record(current, a.currentTime, a.duration); } }}
        onLoadedMetadata={(ev) => setDur(ev.currentTarget.duration)}
        onEnded={() => { if (current) record(current, ev0(audio.current), audio.current?.duration ?? 0, true); playNext(); }} />

      {current && (
        <div className="fixed inset-x-0 bottom-0 z-40 border-t border-outline-variant bg-background/95 px-4 pt-3 backdrop-blur-xl" style={{ paddingBottom: "calc(0.75rem + env(safe-area-inset-bottom))" }}>
          <div className="mx-auto max-w-2xl">
            <p className="truncate text-sm font-bold">{current.title}</p>
            <input type="range" aria-label="Posição" min={0} max={Math.max(dur, 1)} step={1} value={Math.min(time, dur || time)} onChange={(ev) => seekTo(Number(ev.target.value))} className="my-1 w-full" />
            <div className="flex items-center justify-between">
              <span className="w-24 text-xs tabular-nums text-on-surface-variant">{clock(time)} / {dur ? clock(dur) : "--:--"}</span>
              <div className="flex items-center gap-3">
                <button aria-label="Recuar 15 segundos" onClick={() => seek(-15)} className="p-2"><RotateCcw size={22} /></button>
                <button aria-label={playing ? "Pausa" : "Reproduzir"} onClick={togglePlay} className="flex h-12 w-12 items-center justify-center rounded-full bg-primary text-on-primary">{playing ? <Pause size={22} /> : <Play size={22} className="translate-x-px" />}</button>
                <button aria-label="Avançar 30 segundos" onClick={() => seek(30)} className="p-2"><RotateCw size={22} /></button>
              </div>
              <button aria-label="Velocidade" onClick={() => setSpeed(rate >= 2 ? 0.75 : rate === 0.75 ? 1 : rate === 1 ? 1.25 : rate === 1.25 ? 1.5 : 2)} className="w-24 text-right text-sm font-bold text-primary">{rate}×</button>
            </div>
          </div>
        </div>
      )}
    </main>
  );
}
