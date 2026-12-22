import { expect, test } from "@playwright/test";
import { bestOf, findDuplicateGroups, isPending, mainDiagnostics, mainFolderPatches, visibleSiblings } from "../../src/lib/duplicates";
import type { Book } from "../../src/types/library";

const mk = (id: string, title: string, author: string | null, size = 1000, extra: Partial<Book> = {}): Book => ({
  id, drive_file_id: id, title, author, series: null, series_index: null, language: null, publisher: null, isbn: null,
  description: null, cover_url: null, epub_url: null, filesize: size, modified_at: null, created_at: `2026-01-0${id.length}`, updated_at: null, ...extra,
});

test("deteta repetidos por título/autor sem contar acentos, parênteses ou maiúsculas", () => {
  const all = [
    mk("a", "A Sombra do Vento", "Carlos Ruiz Zafón"),
    mk("bb", "a sombra do vento (1)", "Carlos Ruiz Zafon", 2000),
    mk("ccc", "Dom Casmurro", "Machado de Assis"),
    mk("d", "Origem", "Dan Brown"),
    mk("ee", "Origem", "Charles Darwin"), // mesmo título, autores diferentes: não é repetido
  ];
  const g = findDuplicateGroups(all);
  expect(g).toHaveLength(1);
  expect(g[0].books.map((b) => b.id).sort()).toEqual(["a", "bb"]);
  expect(bestOf(g[0].books).id).toBe("bb");
});

test("grupos decididos deixam de estar pendentes", () => {
  const g = (hidden: boolean, ok: boolean) => ({ key: "k", books: [mk("a", "X", null, 1, { dup_ok: ok }), mk("bb", "X", null, 1, { hidden, dup_ok: ok })] });
  expect(isPending(g(false, false))).toBe(true);
  expect(isPending(g(true, false))).toBe(false); // um escondido: sobra uma cópia visível
  expect(isPending(g(false, true))).toBe(false); // mantidos
});

test("página de repetidos: esconder, repor e manter", async ({ page }) => {
  const book = (id: string, extra = {}) => ({ id, title: "Dom Casmurro", author: "Machado de Assis", filesize: 3_000_000, created_at: "2026-01-01", cover_url: null, hidden: false, dup_ok: false, folder: id === "1" ? "Pasta principal" : "Livros do Zé", ...extra });
  let state = { groups: [{ key: "k", books: [book("1"), book("2")] }], hidden: [] as unknown[], total: 2 };
  const calls: unknown[] = [];
  await page.route("**/api/duplicates", async (r) => {
    if (r.request().method() === "POST") {
      const b = r.request().postDataJSON();
      calls.push(b);
      if (b.action === "hide") state = { groups: [], hidden: [book("2", { hidden: true })], total: 2 };
      if (b.action === "unhide") state = { groups: [], hidden: [], total: 2 };
      return r.fulfill({ json: { changed: 1 } });
    }
    return r.fulfill({ json: state });
  });
  await page.goto("/definicoes/duplicados");
  await expect(page.getByText("1 grupo por decidir")).toBeVisible();
  await expect(page.getByText(/Livros do Zé/)).toBeVisible();
  await page.getByRole("button", { name: "Remover da prateleira" }).nth(1).click();
  await expect(page.getByText("Escondidos da app (1)")).toBeVisible();
  expect(calls[0]).toEqual({ action: "hide", ids: ["2"] });
  await page.getByRole("button", { name: "Mostrar na prateleira" }).click();
  await expect(page.getByText("Não há livros repetidos por decidir")).toBeVisible();
});

test("definições: dar nome a uma pasta do Drive", async ({ page }) => {
  let folders: { id: string; name: string; label?: string }[] = [{ id: "1EeDs8G-5nPLLmznJJ9Tlz0mTdK2PGMTn", name: "Pasta sem graça" }];
  await page.route("**/api/auth/status", (r) => r.fulfill({ json: { protected: true, user: { id: "admin", name: "Artur", role: "admin" } } }));
  await page.route("**/api/users", (r) => r.fulfill({ json: { users: [{ id: "admin", name: "Artur", role: "admin" }] } }));
  await page.route("**/api/drive-folders**", async (r) => {
    if (r.request().method() === "PATCH") {
      folders = [{ ...folders[0], label: r.request().postDataJSON().label }];
      return r.fulfill({ json: { folders } });
    }
    return r.fulfill({ json: { folders, envFolders: [], serviceEmail: "d@p.iam.gserviceaccount.com" } });
  });
  await page.goto("/definicoes");
  await page.getByRole("button", { name: /Dar nome a/ }).click();
  await page.getByLabel("Nome da pasta").fill("Livros do Zé");
  await page.getByRole("button", { name: "Guardar", exact: true }).click();
  await expect(page.getByRole("link", { name: "Livros do Zé" })).toBeVisible();
  await expect(page.getByText(/Drive: Pasta sem graça/)).toBeVisible();
});

test("selecionar as mais recentes de cada grupo e esconder de uma vez", async ({ page }) => {
  const b = (id: string, title: string, created: string, size = 1000) => ({ id, title, author: "A", filesize: size, created_at: created, cover_url: null, hidden: false, dup_ok: false, folder: null });
  const groups = [
    { key: "1", books: [b("n1", "Livro X", "2026-03-01"), b("o1", "Livro X", "2026-01-01"), b("m1", "Livro X", "2026-02-01")] },
    { key: "2", books: [b("p1", "Livro Y", "2026-05-01", 500), b("p2", "Livro Y", "2026-05-01", 900)] }, // empate: fica o maior
  ];
  const posted: { action?: string; ids?: string[] } = {};
  await page.route("**/api/duplicates", async (r) => {
    if (r.request().method() === "POST") { Object.assign(posted, r.request().postDataJSON()); return r.fulfill({ json: { changed: 3 } }); }
    return r.fulfill({ json: { groups, hidden: [], total: 5 } });
  });
  await page.goto("/definicoes/duplicados");
  await page.getByRole("button", { name: "Selecionar as mais recentes" }).click();
  await expect(page.getByText("3 selecionados")).toBeVisible();
  await expect(page.getByLabel("Selecionar Livro X para esconder").nth(1)).not.toBeChecked(); // o mais antigo (o1) fica
  await page.getByLabel("Selecionar Livro X para esconder").nth(0).uncheck(); // posso desmarcar à mão
  await expect(page.getByText("2 selecionados")).toBeVisible();
  page.on("dialog", (d) => d.accept());
  await page.getByRole("button", { name: "Esconder selecionados" }).click();
  await expect.poll(() => posted.action).toBe("hide");
  expect([...(posted.ids ?? [])].sort()).toEqual(["m1", "p1"]);
});

test("visibleSiblings devolve a versão em uso de um livro escondido", () => {
  const all = [mk("a", "Dom Casmurro", "Machado de Assis"), mk("bb", "dom casmurro (1)", "Machado de Assis", 2000, { hidden: true }), mk("ccc", "Outro", null)];
  expect(visibleSiblings(all, "bb").map((b) => b.id)).toEqual(["a"]);
  expect(visibleSiblings(all, "ccc")).toEqual([]);
});

test("escondidos: pesquisar por nome/autor (sem acentos) e trocar a versão", async ({ page }) => {
  const mkb = (id: string, title: string, author: string, hidden: boolean, folder: string, extra = {}) => ({ id, title, author, filesize: 2_000_000, created_at: "2026-01-01", cover_url: null, hidden, dup_ok: true, folder, ...extra });
  const cur = mkb("v1", "A Sombra do Vento", "Carlos Ruiz Zafón", false, "Pasta principal");
  let state = {
    groups: [] as unknown[], total: 4,
    hidden: [
      mkb("h1", "A Sombra do Vento", "Carlos Ruiz Zafón", true, "Livros do Zé", { current: [cur] }),
      mkb("h2", "Dom Casmurro", "Machado de Assis", true, "Livros do Zé", { current: [mkb("v2", "Dom Casmurro", "Machado de Assis", false, "Pasta principal")] }),
    ],
  };
  const calls: unknown[] = [];
  await page.route("**/api/duplicates", async (r) => {
    if (r.request().method() === "POST") {
      calls.push(r.request().postDataJSON());
      state = { ...state, hidden: state.hidden.filter((h) => (h as { id: string }).id !== "h1") };
      return r.fulfill({ json: { changed: 2 } });
    }
    return r.fulfill({ json: state });
  });
  await page.goto("/definicoes/duplicados");
  await expect(page.getByText("Escondidos da app (2)")).toBeVisible();
  await expect(page.getByText(/Na app agora: 1.9 MB · Pasta principal/).first()).toBeVisible();

  await page.getByLabel("Pesquisar livros escondidos").fill("zafon");
  await expect(page.getByText("1 de 2")).toBeVisible();
  await expect(page.getByText("Dom Casmurro")).toHaveCount(0);
  await page.getByLabel("Pesquisar livros escondidos").fill("inexistente");
  await expect(page.getByText("Nenhum livro escondido corresponde à pesquisa.")).toBeVisible();
  await page.getByLabel("Pesquisar livros escondidos").fill("sombra");

  let asked = "";
  page.on("dialog", (d) => { asked = d.message(); void d.accept(); });
  await page.getByRole("button", { name: "Trocar" }).click();
  await expect.poll(() => calls.length).toBe(1);
  expect(calls[0]).toEqual({ action: "swap", ids: ["h1"] });
  expect(asked).toContain("Pasta principal");
});

const MAIN = new Set(["principal"]);

test("bestOf prefere a cópia da pasta principal mesmo que seja mais pequena", () => {
  const a = mk("a", "X", null, 9000, { drive_root: "outra" });
  const b = mk("bb", "X", null, 1000, { drive_root: "principal" });
  expect(bestOf([a, b], MAIN).id).toBe("bb");
  expect(bestOf([a, b]).id).toBe("a"); // sem pasta principal definida, vale o maior
});

test("pasta principal ganha: esconde as de outras pastas e repõe a principal escondida", () => {
  const all = [
    // grupo 1 por decidir: principal + outra visíveis
    mk("a", "Dom Casmurro", "Machado", 5000, { drive_root: "outra" }),
    mk("bb", "Dom Casmurro", "Machado", 1000, { drive_root: "principal" }),
    // grupo 2 já decidido (a principal estava escondida, a outra visível)
    mk("c", "Origem", "Dan Brown", 1000, { drive_root: "principal", hidden: true, dup_ok: true }),
    mk("dd", "Origem", "Dan Brown", 9000, { drive_root: "outra", dup_ok: true }),
    // grupo 3 sem cópia na principal: não se mexe
    mk("e", "Ensaio", null, 1, { drive_root: "outra" }),
    mk("ff", "Ensaio", null, 2, { drive_root: "terceira" }),
    // grupo 4: cópia sem pasta conhecida não se esconde
    mk("g", "Peste", "Camus", 1, { drive_root: "principal" }),
    mk("hh", "Peste", "Camus", 2),
  ];
  const all$ = mainFolderPatches(all, MAIN, false);
  expect(all$.find((p) => p.id === "a")).toEqual({ id: "a", hidden: true });
  expect(all$.find((p) => p.id === "dd")).toEqual({ id: "dd", hidden: true });
  expect(all$.find((p) => p.id === "c")).toEqual({ id: "c", hidden: false, dup_ok: true });
  expect(all$.some((p) => ["bb", "e", "ff", "g", "hh"].includes(p.id))).toBe(false);
  // depois da sincronização só se mexe em grupos por decidir: o grupo já decidido (Origem) fica como o admin deixou
  const pend = mainFolderPatches(all, MAIN, true);
  expect(pend.map((p) => p.id)).toEqual(["a"]);
  expect(mainFolderPatches(all, new Set(), false)).toEqual([]);
});

test("botão 'Aplicar a Pasta principal a todos' pede confirmação e chama a ação main", async ({ page }) => {
  let posted: unknown = null;
  await page.route("**/api/duplicates", async (r) => {
    if (r.request().method() === "POST") { posted = r.request().postDataJSON(); return r.fulfill({ json: { changed: 5 } }); }
    return r.fulfill({ json: { groups: [], hidden: [], total: 10, mainPlan: { hide: 4, show: 1 } } });
  });
  await page.goto("/definicoes/duplicados");
  let asked = "";
  page.on("dialog", (d) => { asked = d.message(); void d.accept(); });
  await page.getByRole("button", { name: /Aplicar a Pasta principal a todos \(5\)/ }).click();
  await expect.poll(() => posted).toEqual({ action: "main" });
  expect(asked).toContain("4 cópias de outras pastas ficam escondidas");
});

test("diagnóstico: grupos sem cópia na principal e cópias sem pasta conhecida", () => {
  const all = [
    mk("a", "Origem", "Dan Brown", 1, { drive_root: "outra" }),
    mk("bb", "Origem", "Dan Brown", 2, { drive_root: "terceira" }), // sem cópia na principal
    mk("c", "Peste", "Camus", 1, { drive_root: "principal" }),
    mk("dd", "Peste", "Camus", 2), // pasta desconhecida
  ];
  const d = mainDiagnostics(all, MAIN);
  expect(d.noMain).toEqual(["Origem"]);
  expect(d.unknown).toBe(1);
});

test("página mostra o aviso quando a regra não consegue decidir tudo", async ({ page }) => {
  await page.route("**/api/duplicates", (r) => r.fulfill({ json: { groups: [], hidden: [], total: 3, mainPlan: { hide: 0, show: 0 }, diag: { noMain: ["Origem"], noMainCount: 1, unknown: 2 } } }));
  await page.goto("/definicoes/duplicados");
  await expect(page.getByRole("note")).toContainText("2 cópias visíveis sem pasta conhecida");
  await expect(page.getByRole("note")).toContainText("1 grupo sem nenhuma cópia na Pasta principal");
});

test("com muitos grupos só desenha alguns e há 'Mostrar mais'", async ({ page }) => {
  const b = (id: string, title: string) => ({ id, title, author: "A", filesize: 1000, created_at: "2026-01-01", cover_url: null, hidden: false, dup_ok: false, folder: null });
  const groups = Array.from({ length: 100 }, (_, i) => ({ key: `k${i}`, books: [b(`x${i}`, `Título ${i}`), b(`y${i}`, `Título ${i}`)] }));
  await page.route("**/api/duplicates", (r) => r.fulfill({ json: { groups, hidden: [], total: 200 } }));
  await page.goto("/definicoes/duplicados");
  await expect(page.getByText("100 grupos por decidir")).toBeVisible();
  await expect(page.getByText(/^Título \d+$/)).toHaveCount(60); // 30 grupos × 2 livros
  await page.getByRole("button", { name: /Mostrar mais grupos \(70\)/ }).click();
  await expect(page.getByText(/^Título \d+$/)).toHaveCount(120);
});
