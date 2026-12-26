import { getDb } from "./admin";

/** Páginas extra onde procurar audiobooks, geridas pelo administrador nas Definições. */
export type AudioSource = { url: string; label?: string; addedAt: number };

const doc = () => getDb().collection("config").doc("audio_sources");

export async function listAudioSources(): Promise<AudioSource[]> {
  const snap = await doc().get();
  const v = snap.exists ? (snap.data()?.sources as AudioSource[] | undefined) : undefined;
  return Array.isArray(v) ? v.filter((x) => x && typeof x.url === "string") : [];
}

export async function addAudioSource(url: string, label?: string): Promise<AudioSource[]> {
  const cur = await listAudioSources();
  if (cur.some((s) => s.url === url)) return cur;
  if (cur.length >= 20) throw new Error("Máximo de 20 páginas.");
  const clean = (label ?? "").replace(/\s+/g, " ").trim().slice(0, 40);
  const next = [...cur, { url, ...(clean ? { label: clean } : {}), addedAt: Date.now() }];
  await doc().set({ sources: next });
  return next;
}

export async function removeAudioSource(url: string): Promise<AudioSource[]> {
  const next = (await listAudioSources()).filter((s) => s.url !== url);
  await doc().set({ sources: next });
  return next;
}
