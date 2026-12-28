import { markChanged, readJSON, writeJSON } from "./local-store";

/**
 * Posição de audição dos audiobooks, por episódio, guardada no aparelho e sincronizada entre aparelhos
 * (domínio "audio" do cloud-sync). Alimenta a marca de progresso em cada episódio e o separador "Leitura".
 */
const KEY = "kobosync:audio-progress";
export const AUDIO_EVENT = "kobosync:audio-changed";
export const AUDIO_DONE_RATIO = 0.97;

export type AudioProg = {
  pos: number; // segundos
  dur: number; // segundos (0 = desconhecida)
  ts: number;
  done?: boolean;
  title: string; // título do episódio
  story: string; // chave da história (para abrir a página)
  storyTitle: string;
  n: number; // número do episódio dentro da história
  image?: string | null;
  removed?: boolean; // retirado de "Leitura" pelo utilizador
};
export type AudioProgMap = Record<string, AudioProg>;

export function getAudioProgress(): AudioProgMap {
  const v = readJSON<AudioProgMap>(KEY, {});
  return v && typeof v === "object" && !Array.isArray(v) ? v : {};
}

export function mergeAudio(a: AudioProgMap, b: AudioProgMap): AudioProgMap {
  const out: AudioProgMap = { ...a };
  for (const [id, p] of Object.entries(b ?? {})) {
    if (p && typeof p.ts === "number" && (!out[id] || p.ts > out[id].ts)) out[id] = p;
  }
  return out;
}

export function isFinished(p: Pick<AudioProg, "pos" | "dur" | "done">): boolean {
  return !!p.done || (p.dur > 0 && p.pos >= p.dur * AUDIO_DONE_RATIO);
}

/** Grava a posição de um episódio (só avança o relógio se algo mudou de forma relevante). */
export function saveAudioProgress(id: string, p: Omit<AudioProg, "ts" | "removed">): void {
  const all = getAudioProgress();
  const cur = all[id];
  if (cur && !cur.removed && Math.abs(cur.pos - p.pos) < 2 && !!cur.done === !!p.done) return;
  all[id] = { ...p, ts: Date.now() };
  writeJSON(KEY, all);
  notify();
}

/** Junta posições vindas do leitor nativo do Android (ms) sem apagar o que é mais recente. */
export function importNativePositions(native: Record<string, { pos: number; dur: number; ts: number; done?: boolean }>, meta: (id: string) => Omit<AudioProg, "pos" | "dur" | "ts" | "done"> | null): void {
  const all = getAudioProgress();
  let changed = false;
  for (const [id, n] of Object.entries(native ?? {})) {
    const m = meta(id);
    if (!m || (all[id]?.ts ?? 0) >= n.ts) continue;
    all[id] = { ...m, pos: Math.round(n.pos / 1000), dur: Math.round(n.dur / 1000), ts: n.ts, done: !!n.done };
    changed = true;
  }
  if (changed) { writeJSON(KEY, all); notify(); }
}

/** Retira da lista "Leitura" (a posição do episódio mantém-se; só deixa de aparecer lá). */
export function dismissStory(storyKey: string): void {
  const all = getAudioProgress();
  const ts = Date.now();
  for (const p of Object.values(all)) if (p.story === storyKey) { p.removed = true; p.ts = ts; }
  writeJSON(KEY, all);
  notify();
}

function notify() {
  try { window.dispatchEvent(new Event(AUDIO_EVENT)); } catch {}
  markChanged("audio");
}

export type AudioInProgress = { story: string; storyTitle: string; image: string | null; episodeId: string; episodeTitle: string; n: number; pos: number; dur: number; ts: number; finishedCount: number };

/** Histórias com audição começada: o episódio mais recente por história (ignora histórias totalmente ouvidas e as retiradas). */
export function storiesInProgress(map: AudioProgMap = getAudioProgress()): AudioInProgress[] {
  const by = new Map<string, { latest: [string, AudioProg]; finished: number; anyOpen: boolean; removedAfter: boolean }>();
  for (const [id, p] of Object.entries(map)) {
    const g = by.get(p.story) ?? { latest: [id, p], finished: 0, anyOpen: false, removedAfter: false };
    if (p.ts > g.latest[1].ts) g.latest = [id, p];
    if (isFinished(p)) g.finished++;
    else if (p.pos > 5) g.anyOpen = true;
    by.set(p.story, g);
  }
  const out: AudioInProgress[] = [];
  for (const [story, g] of by) {
    const [id, p] = g.latest;
    if (p.removed) continue;
    if (!g.anyOpen && isFinished(p)) continue; // história acabada ou só episódios ouvidos até ao fim
    // se o último foi acabado, mostra o episódio em curso mais recente
    let cur: [string, AudioProg] = [id, p];
    if (isFinished(p)) {
      const open = Object.entries(map).filter(([, q]) => q.story === story && !isFinished(q) && q.pos > 5).sort((a, b) => b[1].ts - a[1].ts)[0];
      if (open) cur = open;
    }
    out.push({ story, storyTitle: cur[1].storyTitle, image: cur[1].image ?? null, episodeId: cur[0], episodeTitle: cur[1].title, n: cur[1].n, pos: cur[1].pos, dur: cur[1].dur, ts: p.ts, finishedCount: g.finished });
  }
  return out.sort((a, b) => b.ts - a.ts);
}
