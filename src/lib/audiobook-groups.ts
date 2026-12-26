/** Agrupa episódios por história ("Os Maias, Capítulo XVI" → história "Os Maias") e ordena do primeiro ao último. */

export type Ep = { id: string; title: string; description: string; audio: string; duration: number | null; published: string | null; image: string | null };
export type Story = { key: string; title: string; image: string | null; episodes: Ep[]; duration: number };

const ROMAN: Record<string, number> = { I: 1, V: 5, X: 10, L: 50, C: 100, D: 500, M: 1000 };
export function romanToInt(s: string): number {
  let total = 0;
  const u = s.toUpperCase();
  for (let i = 0; i < u.length; i++) {
    const v = ROMAN[u[i]] ?? 0, n = ROMAN[u[i + 1]] ?? 0;
    total += v < n ? -v : v;
  }
  return total;
}
const PARTS: Record<string, number> = { primeira: 1, segunda: 2, terceira: 3, quarta: 4, quinta: 5, sexta: 6 };
const fold = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();


const clean = (t: string) => t.replace(/[\s,:;\-–—|([{]+$/, "").replace(/^[\s,:;\-–—|)\]}]+/, "").trim();
const ROMAN_TOKEN = /^(?=[IVXLCDM]+$)M{0,3}(CM|CD|D?C{0,3})(XC|XL|L?X{0,3})(IX|IV|V?I{0,3})$/;

/** Primeiro número (algarismos ou romano) de um texto, mais a parte ("primeira parte", "parte 2"). */
function numberIn(rest: string): [number, number] | null {
  const f = fold(rest);
  const p = f.match(/\b(primeira|segunda|terceira|quarta|quinta|sexta)\s+parte\b/);
  const pn = f.match(/\bparte\s+(\d+)/);
  const part = p ? PARTS[p[1]] : pn ? Number(pn[1]) : 0;
  const stripped = rest.replace(/\b(primeira|segunda|terceira|quarta|quinta|sexta)\s+parte\b/gi, " ").replace(/\bparte\s+\d+/gi, " ");
  for (const tok of stripped.split(/[^A-Za-z0-9]+/)) {
    if (/^\d+$/.test(tok)) return [Number(tok), part];
    if (tok.length <= 7 && ROMAN_TOKEN.test(tok)) return [romanToInt(tok), part];
  }
  return part ? [1, part] : null;
}

const SEP = "[,:\\-–—|(\\[]*\\s*";
const CHAPTER = new RegExp(`${SEP}\\b(?:cap(?:[ií]tulo|\\.)?|parte|epis[oó]dio|ep\\.?|livro|volume|vol\\.?)\\s*(\\d+|[IVXLCDM]+)\\b`, "i");

/** Nome da história e número de ordem (capítulo, parte) de um episódio. */
export function parseEpisodeTitle(title: string): { story: string; order: [number, number] | null } {
  const t = title.replace(/\s+/g, " ").trim();
  // "Capítulo I - A Abóbada": capítulo à frente, história depois
  const lead = t.match(/^(?:cap(?:[ií]tulo|\.)?|parte|epis[oó]dio)\s*(\d+|[IVXLCDM]+)\s*[:\-–—|,.]\s*(.+)$/i);
  if (lead) {
    const n = /^\d+$/.test(lead[1]) ? Number(lead[1]) : romanToInt(lead[1]);
    return { story: clean(lead[2]), order: [n, 0] };
  }
  const m = t.match(CHAPTER);
  if (m && m.index !== undefined) {
    const story = clean(t.slice(0, m.index));
    const n = /^\d+$/.test(m[1]) ? Number(m[1]) : romanToInt(m[1]);
    const part = numberIn(t.slice(m.index + m[0].length));
    if (story) return { story, order: [n, part?.[1] ?? 0] };
  }
  // "A Abóbada (1 de 5)", "A Abóbada 3/5"
  const of = t.match(/^(.*?)[\s,:\-–—]*\(?\b(\d+)\s*(?:de|\/)\s*\d+\)?\s*$/i);
  if (of && clean(of[1])) return { story: clean(of[1]), order: [Number(of[2]), 0] };
  // "A Abóbada 03" / "A Abóbada #3" / "A Abóbada III" no fim
  const tail = t.match(/^(.*\S)[\s,:\-–—#]+(\d{1,3}|[IVXLCDM]{1,6})\s*$/);
  if (tail && clean(tail[1]).split(" ").length >= 2 && (/^\d+$/.test(tail[2]) || ROMAN_TOKEN.test(tail[2]))) {
    return { story: clean(tail[1]), order: [/^\d+$/.test(tail[2]) ? Number(tail[2]) : romanToInt(tail[2]), 0] };
  }
  return { story: t, order: null };
}

const norm = (s: string) => fold(s).replace(/[^a-z0-9]+/g, " ").trim();
const STOP = new Set(["a", "o", "as", "os", "um", "uma", "de", "do", "da", "dos", "das", "e", "em", "no", "na"]);

export function isTrailerTitle(t: string): boolean {
  return /^\s*(?:o\s+)?trailer\b/i.test(t);
}

type Item = { ep: Ep; story: string; order: [number, number] | null };

export function groupStories(episodes: Ep[]): Story[] {
  const items: Item[] = episodes.filter((e) => !isTrailerTitle(e.title)).map((ep) => ({ ep, ...parseEpisodeTitle(ep.title) }));

  // Episódios sem número reconhecido: juntam-se aos que começam pelas mesmas 2+ palavras ("A Abóbada Parte Final", "A Abóbada - O Cego"...)
  const known = new Set(items.filter((i) => i.order).map((i) => norm(i.story)));
  const byKey = (k: string) => items.filter((i) => norm(i.story) === k);
  for (const it of items) {
    if (it.order) continue;
    const words = norm(it.ep.title).split(" ");
    const hit = [...known].filter((k) => k && (words.join(" ") === k || words.join(" ").startsWith(k + " "))).sort((a, b) => b.length - a.length)[0];
    if (hit) { it.story = byKey(hit)[0].story; it.order = numberIn(it.ep.title.slice(it.story.length)) ?? [9999, 0]; }
  }
  const loose = items.filter((i) => !i.order);
  const clusters = new Map<string, Item[]>();
  for (const it of loose) {
    const w = norm(it.ep.title).split(" ");
    if (w.length < 2 || w.slice(0, 2).every((x) => STOP.has(x))) continue;
    const k = w.slice(0, 2).join(" ");
    clusters.set(k, [...(clusters.get(k) ?? []), it]);
  }
  for (const [, group] of clusters) {
    if (group.length < 2) continue;
    // nome = prefixo comum das palavras
    const ws = group.map((g) => g.ep.title.replace(/\s+/g, " ").trim().split(" "));
    let n = 0;
    while (ws.every((w) => w[n] && norm(w[n]) === norm(ws[0][n]))) n++;
    const prefix = ws[0].slice(0, n);
    while (prefix.length > 2 && (STOP.has(norm(prefix[prefix.length - 1])) || !norm(prefix[prefix.length - 1]))) prefix.pop();
    const name = clean(prefix.join(" "));
    for (const g of group) {
      g.story = name;
      g.order = numberIn(g.ep.title.slice(name.length)) ?? [9999, 0];
    }
  }

  const map = new Map<string, { title: string; items: Item[] }>();
  for (const it of items) {
    const key = norm(it.story);
    const g = map.get(key) ?? { title: it.story, items: [] };
    g.items.push(it);
    map.set(key, g);
  }
  const stories: Story[] = [...map.entries()].map(([key, g]) => {
    g.items.sort((a, b) => {
      if (a.order && b.order && (a.order[0] !== b.order[0] || a.order[1] !== b.order[1])) return a.order[0] - b.order[0] || a.order[1] - b.order[1];
      return (a.ep.published ?? "").localeCompare(b.ep.published ?? "");
    });
    const eps = g.items.map((i) => i.ep);
    return { key, title: g.title, image: eps.find((e) => e.image)?.image ?? null, episodes: eps, duration: eps.reduce((sum, e) => sum + (e.duration ?? 0), 0) };
  });
  return stories.sort((a, b) => a.title.localeCompare(b.title, "pt", { sensitivity: "base" }));
}
