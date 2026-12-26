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

const CHAPTER = /[,:\-–]?\s*\bcap(?:[ií]tulo|\.)?\s*(\d+|[IVXLCDM]+)\b/i;
const TRAILING_PART = /[,:\-–]?\s*\b(?:parte|epis[oó]dio|ep\.?)\s*(\d+)\s*$/i;

/** Nome da história e número de ordem (capítulo, parte) de um episódio. */
export function parseEpisodeTitle(title: string): { story: string; order: [number, number] | null } {
  const t = title.trim();
  const m = t.match(CHAPTER);
  if (m && m.index !== undefined) {
    const story = t.slice(0, m.index).replace(/[\s,:\-–]+$/, "").trim();
    const chapter = /^\d+$/.test(m[1]) ? Number(m[1]) : romanToInt(m[1]);
    const rest = fold(t.slice(m.index + m[0].length));
    const p = rest.match(/\b(primeira|segunda|terceira|quarta|quinta|sexta)\s+parte\b/);
    const n = rest.match(/\bparte\s+(\d+)/);
    const part = p ? PARTS[p[1]] : n ? Number(n[1]) : 0;
    if (story) return { story, order: [chapter, part] };
  }
  const tp = t.match(TRAILING_PART);
  if (tp && tp.index !== undefined) {
    const story = t.slice(0, tp.index).replace(/[\s,:\-–]+$/, "").trim();
    if (story) return { story, order: [Number(tp[1]), 0] };
  }
  return { story: t, order: null };
}

export function groupStories(episodes: Ep[]): Story[] {
  const map = new Map<string, { title: string; items: { ep: Ep; order: [number, number] | null }[] }>();
  for (const ep of episodes) {
    const { story, order } = parseEpisodeTitle(ep.title);
    const key = fold(story);
    const g = map.get(key) ?? { title: story, items: [] };
    g.items.push({ ep, order });
    map.set(key, g);
  }
  const stories: Story[] = [...map.entries()].map(([key, g]) => {
    g.items.sort((a, b) => {
      if (a.order && b.order) return a.order[0] - b.order[0] || a.order[1] - b.order[1];
      return (a.ep.published ?? "").localeCompare(b.ep.published ?? "");
    });
    const eps = g.items.map((i) => i.ep);
    return { key, title: g.title, image: eps.find((e) => e.image)?.image ?? null, episodes: eps, duration: eps.reduce((s, e) => s + (e.duration ?? 0), 0) };
  });
  return stories.sort((a, b) => a.title.localeCompare(b.title, "pt", { sensitivity: "base" }));
}
