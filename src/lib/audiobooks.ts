/** Audiobooks: episódios de um podcast RSS (por omissão, "Livros para Ouvir" no RedCircle). */

export const AUDIOBOOKS_SHOW_URL = process.env.AUDIOBOOKS_SHOW_URL || "https://redcircle.com/shows/livros-para-ouvir";

export type Episode = {
  id: string;
  title: string;
  description: string;
  audio: string;
  duration: number | null; // segundos
  published: string | null; // ISO
  image: string | null;
};

export type Show = { title: string; description: string; image: string | null; link: string; episodes: Episode[] };

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };
function decode(s: string): string {
  return s
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&([a-z]+);/gi, (m, n) => ENTITIES[n.toLowerCase()] ?? m);
}
function text(block: string, tag: string): string | null {
  const m = block.match(new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</${tag}>`, "i"));
  if (!m) return null;
  const v = m[1].trim().replace(/^<!\[CDATA\[([\s\S]*?)\]\]>$/, "$1");
  return v;
}
function attr(block: string, tag: string, name: string): string | null {
  const m = block.match(new RegExp(`<${tag}\\s[^>]*?${name}="([^"]*)"`, "i"));
  return m ? decode(m[1]) : null;
}
function plain(html: string): string {
  return decode(html.replace(/<br\s*\/?>/gi, "\n").replace(/<\/p>/gi, "\n").replace(/<[^>]+>/g, "")).replace(/\n{3,}/g, "\n\n").replace(/Advertising Inquiries:.*$/is, "").trim();
}
export function parseDuration(v: string | null): number | null {
  if (!v) return null;
  const parts = v.trim().split(":").map(Number);
  if (parts.some((n) => !Number.isFinite(n))) return null;
  return parts.reduce((acc, n) => acc * 60 + n, 0) || null;
}

/** Lê um feed RSS de podcast. */
export function parseFeed(xml: string): Show {
  const itemRe = /<item(?:\s[^>]*)?>([\s\S]*?)<\/item>/gi;
  const head = xml.split(/<item[\s>]/i)[0];
  const episodes: Episode[] = [];
  let m: RegExpExecArray | null;
  while ((m = itemRe.exec(xml))) {
    const b = m[1];
    const audio = attr(b, "enclosure", "url");
    if (!audio) continue;
    const title = decode(text(b, "title") ?? "Sem título");
    const guid = text(b, "guid");
    const date = text(b, "pubDate");
    const t = date ? new Date(decode(date)) : null;
    episodes.push({
      id: decode(guid ?? audio),
      title,
      description: plain(text(b, "description") ?? text(b, "itunes:summary") ?? ""),
      audio,
      duration: parseDuration(text(b, "itunes:duration")),
      published: t && !isNaN(t.getTime()) ? t.toISOString() : null,
      image: attr(b, "itunes:image", "href"),
    });
  }
  return {
    title: decode(text(head, "title") ?? "Audiobooks"),
    description: plain(text(head, "description") ?? ""),
    image: attr(head, "itunes:image", "href") ?? text(head.replace(/[\s\S]*<image>/i, ""), "url"),
    link: decode(text(head, "link") ?? AUDIOBOOKS_SHOW_URL),
    episodes,
  };
}

const UA = { "User-Agent": "Mozilla/5.0 (compatible; KoboSync/1.0)" };

/** Descobre o endereço do feed RSS: variável de ambiente, página do programa ou pesquisa da Apple. */
export async function discoverFeedUrl(): Promise<string> {
  if (process.env.AUDIOBOOKS_FEED_URL) return process.env.AUDIOBOOKS_FEED_URL;
  try {
    const res = await fetch(AUDIOBOOKS_SHOW_URL, { headers: UA, signal: AbortSignal.timeout(10_000) });
    if (res.ok) {
      const html = await res.text();
      const m = html.match(/https?:\/\/feeds\.redcircle\.com\/[0-9a-f-]{36}/i);
      if (m) return m[0];
    }
  } catch { /* tenta a seguir */ }
  const res = await fetch("https://itunes.apple.com/search?media=podcast&entity=podcast&limit=10&country=pt&term=" + encodeURIComponent("Livros para Ouvir"), { headers: UA, signal: AbortSignal.timeout(10_000) });
  const data = (await res.json()) as { results?: { collectionName?: string; feedUrl?: string }[] };
  const hit = data.results?.find((r) => /redcircle\.com/i.test(r.feedUrl ?? "") && /livros para ouvir/i.test(r.collectionName ?? ""));
  if (!hit?.feedUrl) throw new Error("feed não encontrado");
  return hit.feedUrl;
}

let cache: { at: number; show: Show } | null = null;
const TTL = 60 * 60 * 1000;

export async function getAudiobooks(force = false): Promise<Show> {
  if (!force && cache && Date.now() - cache.at < TTL) return cache.show;
  const feed = await discoverFeedUrl();
  const res = await fetch(feed, { headers: UA, signal: AbortSignal.timeout(20_000) });
  if (!res.ok) throw new Error(`feed HTTP ${res.status}`);
  const show = parseFeed(await res.text());
  if (!show.episodes.length) throw new Error("feed sem episódios");
  cache = { at: Date.now(), show };
  return show;
}
