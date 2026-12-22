import type { Book } from "@/types/library";

/** Normaliza para comparar: sem acentos, maiúsculas, parênteses, pontuação nem espaços a mais. */
const norm = (s: string | null | undefined) =>
  (s ?? "")
    .normalize("NFD").replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[([{].*?[)\]}]/g, " ")
    .replace(/\b(copy|copia|cópia)\b/g, " ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

export type DupGroup = { key: string; books: Book[] };

/**
 * Livros repetidos = mesmo título e mesmo autor (ou um deles sem autor).
 * Grupos só com um livro visível, ou já marcados como "manter", não precisam de decisão.
 */
const groupsCache = new WeakMap<Book[], DupGroup[]>();

/** Memoizado por lista: a mesma lista de livros calcula os grupos uma só vez (a página chama isto várias vezes). */
export function findDuplicateGroups(all: Book[]): DupGroup[] {
  const hit = groupsCache.get(all);
  if (hit) return hit;
  const groups = computeGroups(all);
  groupsCache.set(all, groups);
  return groups;
}

function computeGroups(all: Book[]): DupGroup[] {
  const byTitle = new Map<string, Book[]>();
  for (const b of all) {
    const t = norm(b.title);
    if (t.length < 2) continue;
    const list = byTitle.get(t);
    if (list) list.push(b); else byTitle.set(t, [b]);
  }
  const groups: DupGroup[] = [];
  for (const [t, list] of byTitle) {
    if (list.length < 2) continue;
    const na = list.map((b) => norm(b.author));
    const authors = new Set(na.filter(Boolean));
    if (authors.size <= 1) {
      groups.push({ key: t, books: list });
    } else {
      // autores diferentes com o mesmo título não são repetidos; só agrupa por autor
      for (const a of authors) {
        const same = list.filter((_, i) => na[i] === a || !na[i]);
        if (same.length >= 2) groups.push({ key: `${t}|${a}`, books: same });
      }
    }
  }
  return groups;
}

export const isPending = (g: DupGroup) => g.books.filter((b) => !b.hidden).length >= 2 && !g.books.every((b) => b.dup_ok || b.hidden);

/** Cópia que vem da pasta principal (a do ambiente). Sem pastas principais definidas, nenhuma conta. */
export const isMainBook = (b: Book, mainRoots: ReadonlySet<string>) => !!b.drive_root && mainRoots.has(b.drive_root);

/** Melhor candidato a manter: uma da pasta principal, se houver; depois o maior ficheiro; em empate, o mais antigo. */
export function bestOf(books: Book[], mainRoots: ReadonlySet<string> = new Set()): Book {
  const main = books.filter((b) => isMainBook(b, mainRoots));
  const pool = main.length ? main : books;
  return [...pool].sort((a, b) => (b.filesize ?? 0) - (a.filesize ?? 0) || (a.created_at ?? "").localeCompare(b.created_at ?? ""))[0];
}

export type DupPatch = { id: string; hidden: boolean; dup_ok?: boolean };

/**
 * Regra "a pasta principal ganha": em cada grupo de repetidos que tenha uma cópia na pasta principal,
 * esconde as cópias visíveis que sabemos serem de outra pasta e garante que há uma da pasta principal visível.
 * Cópias sem pasta conhecida (ainda por sincronizar) não se mexem.
 * `onlyPending`: só grupos ainda por decidir (usado depois de cada sincronização, para não desfazer escolhas do administrador).
 */
export function mainFolderPatches(all: Book[], mainRoots: ReadonlySet<string>, onlyPending: boolean): DupPatch[] {
  if (mainRoots.size === 0) return [];
  const out = new Map<string, DupPatch>();
  for (const g of findDuplicateGroups(all)) {
    if (onlyPending && !isPending(g)) continue;
    const main = g.books.filter((b) => isMainBook(b, mainRoots));
    if (main.length === 0) continue;
    let touched = false;
    for (const b of g.books) {
      if (!b.hidden && b.drive_root && !mainRoots.has(b.drive_root)) { out.set(b.id, { id: b.id, hidden: true }); touched = true; }
    }
    if (touched && main.every((b) => b.hidden)) {
      const keep = bestOf(main, mainRoots);
      out.set(keep.id, { id: keep.id, hidden: false, dup_ok: true });
    }
  }
  return [...out.values()];
}

/** Cópias visíveis (não escondidas) do mesmo livro — a "versão em uso" de um livro escondido. */
export function visibleSiblings(all: Book[], id: string): Book[] {
  const out = new Map<string, Book>();
  for (const g of findDuplicateGroups(all)) {
    if (!g.books.some((b) => b.id === id)) continue;
    for (const b of g.books) if (b.id !== id && !b.hidden) out.set(b.id, b);
  }
  return [...out.values()];
}

export type MainDiag = { noMain: string[]; unknown: number };

/**
 * Onde a regra da pasta principal não consegue decidir, apesar de haver repetidos visíveis:
 * grupos sem nenhuma cópia (conhecida) na pasta principal, e cópias visíveis sem pasta conhecida.
 */
export function mainDiagnostics(all: Book[], mainRoots: ReadonlySet<string>): MainDiag {
  const noMain: string[] = [];
  let unknown = 0;
  for (const g of findDuplicateGroups(all)) {
    const visible = g.books.filter((b) => !b.hidden);
    if (visible.length < 2) continue;
    const hasMain = g.books.some((b) => isMainBook(b, mainRoots));
    const other = visible.some((b) => b.drive_root && !mainRoots.has(b.drive_root));
    const unk = visible.filter((b) => !b.drive_root).length;
    if (unk) unknown += unk;
    if (other && !hasMain) noMain.push(visible[0].title);
  }
  return { noMain, unknown };
}

const versionsCache = new WeakMap<Book[], Map<string, Book[]>>();

/**
 * Para cada livro visível que tenha mais de uma versão ativa (visível), as versões visíveis do mesmo livro
 * (incluindo ele próprio). Livros sem repetidos visíveis não aparecem no mapa. Memoizado por lista.
 */
export function visibleVersions(all: Book[]): Map<string, Book[]> {
  const hit = versionsCache.get(all);
  if (hit) return hit;
  const out = new Map<string, Book[]>();
  for (const g of findDuplicateGroups(all.filter((b) => !b.hidden))) {
    for (const b of g.books) {
      const merged = new Map((out.get(b.id) ?? []).map((x) => [x.id, x]));
      for (const x of g.books) merged.set(x.id, x);
      out.set(b.id, [...merged.values()]);
    }
  }
  versionsCache.set(all, out);
  return out;
}

/**
 * Para cada livro escondido, as cópias visíveis do mesmo livro (a "versão em uso"), numa só passagem.
 * Equivale a chamar visibleSiblings para cada escondido, mas sem recalcular os grupos de cada vez.
 */
export function visibleSiblingsIndex(all: Book[]): Map<string, Book[]> {
  const out = new Map<string, Map<string, Book>>();
  for (const g of findDuplicateGroups(all)) {
    const visible = g.books.filter((b) => !b.hidden);
    if (!visible.length) continue;
    for (const b of g.books) {
      if (!b.hidden) continue;
      let m = out.get(b.id);
      if (!m) out.set(b.id, (m = new Map()));
      for (const v of visible) m.set(v.id, v);
    }
  }
  return new Map([...out].map(([id, m]) => [id, [...m.values()]]));
}
