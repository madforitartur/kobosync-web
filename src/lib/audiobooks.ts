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
  source?: string; // fonte extra (página adicionada nas Definições)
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
/** "Trailer" do programa: não é um audiobook. */
export function isTrailer(title: string, episodeType?: string | null): boolean {
  return /^trailer$/i.test((episodeType ?? "").trim()) || /^\s*(?:o\s+)?trailer\b/i.test(title);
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
    if (isTrailer(title, text(b, "itunes:episodeType"))) continue;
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

/* ───────── Fontes extra: páginas onde procurar mais audiobooks (definidas pelo administrador) ───────── */

function isPrivateHost(host: string): boolean {
  const h = host.toLowerCase().replace(/^\[|\]$/g, "");
  if (h === "localhost" || h.endsWith(".local") || h.endsWith(".internal")) return true;
  if (/^(\d+)\.(\d+)\.(\d+)\.(\d+)$/.test(h)) {
    const [a, b] = h.split(".").map(Number);
    return a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || a >= 224;
  }
  return h.includes(":") && (h === "::1" || h.startsWith("fc") || h.startsWith("fd") || h.startsWith("fe80"));
}

/** Só endereços http(s) públicos (a página é aberta pelo servidor). */
export function validSourceUrl(raw: string): URL | null {
  try {
    const u = new URL(raw.trim());
    if (!/^https?:$/.test(u.protocol) || u.username || u.password || isPrivateHost(u.hostname)) return null;
    return u;
  } catch { return null; }
}

async function safeGet(url: string, hops = 3): Promise<{ body: string; url: string; type: string }> {
  let cur = url;
  for (let i = 0; i <= hops; i++) {
    const u = validSourceUrl(cur);
    if (!u) throw new Error("endereço não permitido");
    const res = await fetch(u, { headers: { ...UA, Accept: "text/html,application/rss+xml,application/xml,*/*" }, redirect: "manual", signal: AbortSignal.timeout(15_000) });
    if (res.status >= 300 && res.status < 400 && res.headers.get("location")) { cur = new URL(res.headers.get("location")!, u).toString(); continue; }
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const len = Number(res.headers.get("content-length") ?? 0);
    if (len > 5_000_000) throw new Error("página demasiado grande");
    return { body: (await res.text()).slice(0, 5_000_000), url: u.toString(), type: res.headers.get("content-type") ?? "" };
  }
  throw new Error("demasiados redirecionamentos");
}

const AUDIO_EXT = /\.(?:mp3|m4a|m4b|aac|ogg|oga|opus|wav)(?:[?#].*)?$/i;

function nameFromUrl(u: string): string {
  try { return decodeURIComponent(new URL(u).pathname.split("/").pop() ?? "").replace(/\.[a-z0-9]+$/i, "").replace(/[_]+/g, " ").trim(); } catch { return u; }
}

/** Procura audiobooks numa página: feed RSS (da própria página ou indicado nela), <audio> ou ligações para ficheiros de áudio. */
export async function scrapeSource(sourceUrl: string, label?: string): Promise<Episode[]> {
  const page = await safeGet(sourceUrl);
  const tag = (eps: Episode[]) => eps.map((e) => ({ ...e, source: label || new URL(sourceUrl).hostname }));
  if (/<rss[\s>]|<feed[\s>]/i.test(page.body.slice(0, 2000)) || /xml/i.test(page.type)) return tag(parseFeed(page.body).episodes);

  const rss = page.body.match(/<link[^>]+type=["']application\/(?:rss|atom)\+xml["'][^>]*>/i)?.[0];
  const rssHref = rss?.match(/href=["']([^"']+)["']/i)?.[1];
  if (rssHref) {
    try {
      const feed = await safeGet(new URL(decode(rssHref), page.url).toString());
      const eps = parseFeed(feed.body).episodes;
      if (eps.length) return tag(eps);
    } catch { /* usa as ligações da página */ }
  }

  const base = page.url;
  const abs = (h: string) => { try { return new URL(decode(h.trim()), base).toString(); } catch { return null; } };
  const image = page.body.match(/<meta[^>]+property=["']og:image["'][^>]+content=["']([^"']+)["']/i)?.[1] ?? null;
  const seen = new Set<string>();
  const out: Episode[] = [];
  const add = (href: string | undefined, title: string | null) => {
    const audio = href ? abs(href) : null;
    if (!audio || !validSourceUrl(audio) || seen.has(audio)) return;
    seen.add(audio);
    const t = decode((title ?? "").replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim() || nameFromUrl(audio);
    if (isTrailer(t)) return;
    out.push({ id: audio, title: t, description: "", audio, duration: null, published: null, image: image ? abs(image) : null });
  };
  for (const m of page.body.matchAll(/<a\s[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi)) if (AUDIO_EXT.test(m[1])) add(m[1], m[2]);
  for (const m of page.body.matchAll(/<(?:audio|source)\s[^>]*src=["']([^"']+)["'][^>]*>/gi)) if (AUDIO_EXT.test(m[1]) || /type=["']audio/i.test(m[0])) add(m[1], null);
  return tag(out);
}

/* ───────── Junta tudo ───────── */

let cache: { at: number; show: Show } | null = null;
const TTL = 60 * 60 * 1000;
export function clearAudiobooksCache() { cache = null; }

export async function getAudiobooks(force = false): Promise<Show> {
  if (!force && cache && Date.now() - cache.at < TTL) return cache.show;
  const { listAudioSources } = await import("@/lib/firebase/audio-sources");
  const [main, sources] = await Promise.all([
    (async () => {
      const feed = await discoverFeedUrl();
      const res = await fetch(feed, { headers: UA, signal: AbortSignal.timeout(20_000) });
      if (!res.ok) throw new Error(`feed HTTP ${res.status}`);
      return parseFeed(await res.text());
    })().catch((e) => ({ error: e as Error })),
    listAudioSources().catch(() => []),
  ]);
  const extra = (await Promise.all(sources.map((src) => scrapeSource(src.url, src.label).catch(() => [] as Episode[])))).flat();
  if ("error" in main && !extra.length) throw main.error;
  const base: Show = "error" in main ? { title: "Audiobooks", description: "", image: null, link: AUDIOBOOKS_SHOW_URL, episodes: [] } : main;
  const have = new Set(base.episodes.map((e) => e.audio));
  const show: Show = { ...base, episodes: [...base.episodes, ...extra.filter((e) => !have.has(e.audio))] };
  if (!show.episodes.length) throw new Error("sem episódios");
  cache = { at: Date.now(), show };
  return show;
}
