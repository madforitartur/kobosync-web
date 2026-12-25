import { expect, test, type Page } from "@playwright/test";
import { contentDisposition } from "../../src/lib/disposition";
import { bookFileBase } from "../../src/lib/book-title";
import { visibleSiblings, visibleSiblingsIndex, visibleVersions } from "../../src/lib/duplicates";
import type { Book } from "../../src/types/library";
import { BOOKS, mockApi } from "./mock";

const mk = (id: string, title: string, author: string | null, extra: Partial<Book> = {}): Book => ({
  id, drive_file_id: id, title, author, series: null, series_index: null, language: null, publisher: null, isbn: null,
  description: null, cover_url: null, epub_url: null, filesize: 1000, modified_at: null, created_at: null, updated_at: null, ...extra,
});

test("versões ativas: só contam as visíveis e livros únicos não aparecem", () => {
  const all = [
    mk("a", "Dom Casmurro", "Machado"), mk("bb", "Dom Casmurro (1)", "Machado"),
    mk("c", "Origem", "Dan Brown"), mk("dd", "Origem", "Dan Brown", { hidden: true }),
    mk("e", "Peste", "Camus"),
  ];
  const v = visibleVersions(all);
  expect(v.get("a")!.map((b) => b.id).sort()).toEqual(["a", "bb"]);
  expect(v.get("bb")!.length).toBe(2);
  expect(v.has("c")).toBe(false); // a outra cópia está escondida: só há uma versão ativa
  expect(v.has("e")).toBe(false);
  expect(visibleVersions(all)).toBe(v); // memoizado
});

const asUser = (page: Page, user: object) =>
  page.route("**/api/auth/status", (r) => r.fulfill({ json: { protected: true, user } }));

test.describe("permissão de gestor de livros", () => {
  test("o gestor vê 'Livros repetidos' no menu hambúrguer logo abaixo de 'Livros em PDF'; sem permissão não vê", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 780 });
    await mockApi(page);
    await asUser(page, { id: "u1", name: "Ana", role: "user", canManageBooks: true });
    await page.goto("/");
    await page.getByRole("button", { name: "Abrir menu" }).click();
    const rep = page.getByRole("link", { name: "Livros repetidos" });
    await expect(rep).toHaveAttribute("href", "/definicoes/duplicados");
    const pdf = (await page.getByRole("link", { name: "Livros em PDF" }).boundingBox())!;
    const r = (await rep.boundingBox())!;
    expect(r.y).toBeGreaterThan(pdf.y);
    expect(r.y - pdf.y).toBeLessThan(90); // logo a seguir
  });

  test("sem permissão não há ligação à gestão", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 780 });
    await mockApi(page);
    await asUser(page, { id: "u2", name: "Rui", role: "user", canManageBooks: false });
    await page.goto("/");
    await page.getByRole("button", { name: "Abrir menu" }).click();
    await expect(page.getByRole("link", { name: "Livros em PDF" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Livros repetidos" })).toHaveCount(0);
  });

  test("o gestor com permissão vê o botão de ocultar na biblioteca", async ({ page }) => {
    await mockApi(page);
    await asUser(page, { id: "u1", name: "Ana", role: "user", canManageBooks: true });
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/");
    await page.getByRole("button", { name: "Opções de Livro 3", exact: true }).click();
    await expect(page.getByRole("button", { name: "Ocultar da lista" })).toBeVisible();
  });

  test("o administrador dá e retira a permissão a um utilizador", async ({ page }) => {
    await mockApi(page);
    await asUser(page, { id: "admin", name: "Artur", role: "admin", canManageBooks: true });
    let users = [{ id: "admin", name: "Artur", role: "admin", canManageBooks: true }, { id: "u1", name: "Ana", role: "user", canManageBooks: false }];
    const patches: unknown[] = [];
    await page.route("**/api/drive-folders**", (r) => r.fulfill({ json: { envFolders: [], folders: [] } }));
    await page.route("**/api/users", (r) => r.fulfill({ json: { users } }));
    await page.route("**/api/users/u1", (r) => {
      patches.push(r.request().postDataJSON());
      users = users.map((u) => (u.id === "u1" ? { ...u, canManageBooks: true } : u));
      return r.fulfill({ json: { ok: true } });
    });
    await page.goto("/definicoes");
    const box = page.getByRole("checkbox", { name: "Ana pode gerir os livros" });
    await expect(box).not.toBeChecked();
    await box.click();
    await expect.poll(() => patches).toEqual([{ canManageBooks: true }]);
    await expect(box).toBeChecked();
    await expect(page.getByRole("checkbox", { name: /Artur/ })).toHaveCount(0); // o administrador não precisa
  });
});

test.describe("lista de gestão: todos os livros", () => {
  const item = (id: string, title: string, hidden = false, extra = {}) => ({ id, title, author: "Eça de Queirós", filesize: 3_145_728, cover_url: null, hidden, repeated: false, versions: 0, folder: "Pasta principal", ...extra });

  test("pesquisa, mostra nome/autor/tamanho/capa e alterna Remover/Mostrar na prateleira", async ({ page }) => {
    const queries: string[] = [];
    const posts: unknown[] = [];
    await page.route("**/api/duplicates", (r) => {
      if (r.request().method() === "POST") { posts.push(r.request().postDataJSON()); return r.fulfill({ json: { changed: 1 } }); }
      return r.fulfill({ json: { groups: [], hidden: [], total: 3 } });
    });
    await page.route("**/api/manage/books**", (r) => {
      const u = new URL(r.request().url());
      queries.push(`${u.searchParams.get("q")}|${u.searchParams.get("filter")}`);
      const all = [item("1", "Os Maias"), item("2", "A Relíquia", true), item("3", "O Primo Basílio", false, { versions: 2, repeated: true })];
      const q = (u.searchParams.get("q") ?? "").toLowerCase();
      const f = u.searchParams.get("filter");
      const list = all.filter((b) => b.title.toLowerCase().includes(q) && (f === "hidden" ? b.hidden : f === "repeated" ? b.repeated : true));
      return r.fulfill({ json: { items: list, total: list.length, page: 1, totalPages: 1, counts: { all: 3, repeated: 1, hidden: 1 } } });
    });
    await page.goto("/definicoes/duplicados");
    await page.getByRole("tab", { name: "Todos os livros" }).click();

    await expect(page.getByText("Os Maias", { exact: true })).toBeVisible();
    await expect(page.getByText("3.0 MB", { exact: false }).first()).toBeVisible();
    await expect(page.getByText("Eça de Queirós").first()).toBeVisible();
    await expect(page.getByText("2 versões ativas")).toBeVisible(); // sinalizado
    await expect(page.getByRole("link", { name: "Ver Os Maias na biblioteca" })).toHaveAttribute("href", "/?q=Os%20Maias");

    // remover da prateleira
    await page.getByRole("button", { name: "Remover da prateleira" }).first().click();
    await expect.poll(() => posts).toEqual([{ action: "hide", ids: ["1"] }]);
    await expect(page.getByText("removido da prateleira.")).toBeVisible();
    // o escondido tem "Mostrar na prateleira"
    await page.getByRole("button", { name: "Mostrar na prateleira" }).first().click();
    await expect.poll(() => posts.length).toBe(2);

    // pesquisa e filtro
    await page.getByLabel("Pesquisar em todos os livros").fill("primo");
    await expect(page.getByText("O Primo Basílio", { exact: true })).toBeVisible();
    await expect(page.getByText("Os Maias", { exact: true })).toHaveCount(0);
    expect(queries.some((q) => q.startsWith("primo|"))).toBe(true);
    await page.getByLabel("Pesquisar em todos os livros").fill("");
    await page.getByRole("tab", { name: /Removidos da prateleira/ }).click();
    await expect(page.getByText("A Relíquia", { exact: true })).toBeVisible();
    await expect(page.getByText("Os Maias", { exact: true })).toHaveCount(0);
  });
});

test.describe("várias versões ativas na biblioteca", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test("o livro é sinalizado e o utilizador escolhe qual ler", async ({ page }) => {
    await mockApi(page);
    await page.route(/\/api\/books(\?|$)/, async (r) => {
      const books = BOOKS.map((b) => (b.id === "b0" ? { ...b, versions: 2 } : b));
      return r.fulfill({ json: { books, total: books.length, page: 1, totalPages: 1 } });
    });
    await page.route("**/api/books/b0/versions", (r) =>
      r.fulfill({ json: { versions: [
        { id: "b0", title: "Livro 0", author: "Rui Costa", filesize: 2_000_000, created_at: "2026-01-01", cover_url: null, folder: "Pasta principal" },
        { id: "b0x", title: "Livro 0 (1)", author: "Rui Costa", filesize: 900_000, created_at: "2026-02-01", cover_url: null, folder: "Livros do Zé" },
      ] } }));
    await page.goto("/");
    await expect(page.getByLabel("2 versões")).toHaveCount(1); // selo só no livro com versões

    await page.getByRole("button", { name: "Opções de Livro 0", exact: true }).click();
    await page.getByRole("button", { name: "Escolher versão (2)" }).click();
    await expect(page.getByRole("heading", { name: "Escolher versão" })).toBeVisible();
    await expect(page.getByText("Pasta principal", { exact: false }).first()).toBeVisible();
    await expect(page.getByText("Livros do Zé", { exact: false })).toBeVisible();
    await expect(page.getByText("a que abriste")).toBeVisible();
    const popup = page.waitForEvent("popup");
    await page.getByRole("button", { name: "Ler esta" }).nth(1).click();
    expect((await popup).url()).toContain("/read/b0x"); // abre a versão escolhida, não a que estava na lista
  });

  test("um livro sem várias versões não mostra 'Escolher versão'", async ({ page }) => {
    await mockApi(page);
    await page.goto("/");
    await page.getByRole("button", { name: "Opções de Livro 1", exact: true }).click();
    await expect(page.getByRole("button", { name: /Escolher versão/ })).toHaveCount(0);
  });
});

test("índice de irmãos visíveis é igual ao cálculo por livro e é rápido", () => {
  const all: Book[] = [];
  for (let i = 0; i < 3000; i++) {
    all.push(mk(`a${i}`, `Livro número ${i}`, `Autor ${i % 300}`));
    all.push(mk(`b${i}`, `Livro número ${i}`, `Autor ${i % 300}`, { hidden: i % 5 === 0 }));
  }
  const t0 = Date.now();
  const idx = visibleSiblingsIndex(all);
  expect(Date.now() - t0).toBeLessThan(2000);
  for (const b of all.filter((x) => x.hidden).slice(0, 50)) {
    expect((idx.get(b.id) ?? []).map((x) => x.id).sort()).toEqual(visibleSiblings(all, b.id).map((x) => x.id).sort());
  }
  expect(idx.has("a1")).toBe(false);
});

test("nome do ficheiro descarregado: Título_Autor", () => {
  expect(bookFileBase("#4 O Hobbit", "J. R. R. Tolkien")).toBe("O Hobbit_J. R. R. Tolkien");
  expect(bookFileBase("Dom_Casmurro", "Machado/de Assis")).toBe("Dom Casmurro_Machado-de Assis");
  expect(bookFileBase("Sem Autor", null)).toBe("Sem Autor");
  expect(bookFileBase(null, "X")).toBe("livro_X");
});

test("Content-Disposition: inline no iPhone, attachment nos restantes, com o nome", () => {
  const req = (ua: string) => new Request("http://x", { headers: { "user-agent": ua } });
  const iphone = contentDisposition(req("Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)"), "Pão_Autor.epub");
  expect(iphone).toMatch(/^inline;/);
  expect(iphone).toContain("filename*=UTF-8''P%C3%A3o_Autor.epub");
  expect(contentDisposition(req("Mozilla/5.0 (Linux; Android 14)"), "A_B.epub")).toMatch(/^attachment; filename="A_B.epub"/);
});
