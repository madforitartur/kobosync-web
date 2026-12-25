import { expect, test } from "@playwright/test";
import { mockApi } from "./mock";

test.describe("PC", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test("clicar na capa abre o menu e seleciona; painel de seleção aparece", async ({ page }) => {
    await mockApi(page);
    await page.goto("/");
    await expect(page.getByRole("button", { name: "Opções de Livro 0", exact: true })).toBeVisible();
    await expect(page.getByLabel("Ações do livro")).toHaveCount(0);

    await page.getByRole("button", { name: "Opções de Livro 0", exact: true }).click();
    await page.getByRole("button", { name: "Adicionar à seleção" }).click();
    await expect(page.getByRole("complementary", { name: "Seleção" })).toContainText("1 livro");
  });

  test("shift+clique seleciona um intervalo", async ({ page }) => {
    await mockApi(page);
    await page.goto("/");
    await page.getByRole("button", { name: "Opções de Livro 1", exact: true }).click({ modifiers: ["Control"] });
    await page.getByRole("button", { name: "Opções de Livro 4", exact: true }).click({ modifiers: ["Shift"] });
    await expect(page.getByRole("complementary", { name: "Seleção" })).toContainText("4 livros");
  });

  test("filtro por autor e pesquisa", async ({ page }) => {
    await mockApi(page);
    await page.goto("/");
    await page.getByRole("button", { name: "Filtros" }).click();
    await page.getByPlaceholder("Escreve para procurar…").first().fill("Ana Silva");
    await page.getByRole("button", { name: "Ver resultados" }).click();
    await expect(page.getByText("Autor: Ana Silva")).toBeVisible();
    await expect(page.getByRole("button", { name: "Opções de Livro 0", exact: true })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Opções de Livro 1", exact: true })).toBeVisible();
  });

  test("navegação: séries e autores", async ({ page }) => {
    await mockApi(page);
    await page.goto("/");
    await page.getByRole("complementary", { name: "Navegação principal" }).getByRole("button", { name: /Séries/ }).click();
    await page.getByRole("button", { name: /Saga/ }).click();
    await expect(page.getByText("Série: Saga")).toBeVisible();
  });
});

test.describe("Telemóvel", () => {
  test.use({ viewport: { width: 360, height: 740 }, hasTouch: true, isMobile: true });

  test("hambúrguer, menu inferior com 5 itens e seleção visível", async ({ page }) => {
    await mockApi(page);
    await page.goto("/");
    await expect(page.getByLabel("Abrir menu")).toBeVisible();
    await expect(page.locator("nav button")).toHaveCount(5);

    await page.getByRole("button", { name: "Opções de Livro 0", exact: true }).click();
    await page.getByRole("button", { name: "Adicionar à seleção" }).click();
    await expect(page.locator(".grayscale")).toHaveCount(1);
  });

  test("modo selecionar e coleção", async ({ page }) => {
    await mockApi(page);
    await page.goto("/");
    await page.getByRole("button", { name: "Modo de seleção" }).click();
    await page.getByRole("button", { name: "Selecionar Livro 2", exact: true }).click();
    await page.getByRole("button", { name: "Selecionar Livro 3", exact: true }).click();
    await expect(page.getByRole("toolbar", { name: "Ações da seleção" })).toContainText("2 selecionados");
    await page.getByRole("button", { name: "Coleção" }).click();
    await page.getByPlaceholder("Nova coleção…").fill("Favoritos");
    await page.getByRole("button", { name: "Criar" }).click();
    await expect(page.getByRole("button", { name: "Favoritos" })).toBeVisible();
  });
});

test("o menu do livro tem 'Descarregar EPUB' logo abaixo de 'Adicionar à seleção'", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await mockApi(page);
  await page.goto("/");
  await page.getByRole("button", { name: "Opções de Livro 3", exact: true }).click();
  const sel = page.getByRole("button", { name: "Adicionar à seleção" });
  const dl = page.getByRole("link", { name: "Descarregar EPUB" });
  await expect(dl).toHaveAttribute("href", "/api/books/b3/download");
  await expect(dl).toHaveAttribute("target", "_blank");
  const a = (await sel.boundingBox())!, b = (await dl.boundingBox())!;
  expect(b.y).toBeGreaterThan(a.y);
  expect(b.y - a.y).toBeLessThan(60);
});

test.describe("ocultar livro (administrador)", () => {
  test.use({ viewport: { width: 1440, height: 900 } });
  const admin = (page: import("@playwright/test").Page) =>
    page.route("**/api/auth/status", (r) => r.fulfill({ json: { protected: true, user: { id: "admin", name: "Artur", role: "admin" } } }));

  test("o administrador vê 'Ocultar da lista' abaixo de 'Marcar como lido' e o pedido é enviado", async ({ page }) => {
    await mockApi(page);
    await admin(page);
    let posted: unknown = null;
    await page.route("**/api/duplicates", (r) => { posted = r.request().postDataJSON(); return r.fulfill({ json: { changed: 1 } }); });
    await page.goto("/");
    await page.getByRole("button", { name: "Opções de Livro 3", exact: true }).click();
    const finished = page.getByRole("button", { name: "Marcar como lido" });
    const hide = page.getByRole("button", { name: "Ocultar da lista" });
    await expect(hide).toBeVisible();
    expect((await hide.boundingBox())!.y).toBeGreaterThan((await finished.boundingBox())!.y); // fica por baixo
    let asked = "";
    page.on("dialog", (d) => { asked = d.message(); void d.accept(); });
    await hide.click();
    await expect.poll(() => posted).toEqual({ action: "hide", ids: ["b3"] });
    expect(asked).toContain("Livros repetidos");
    await expect(page.getByText(/ocultado/)).toBeVisible();
  });

  test("quem não é administrador não vê o botão", async ({ page }) => {
    await mockApi(page);
    await page.route("**/api/auth/status", (r) => r.fulfill({ json: { protected: true, user: { id: "u1", name: "Ana", role: "user" } } }));
    await page.goto("/");
    await page.getByRole("button", { name: "Opções de Livro 3", exact: true }).click();
    await expect(page.getByRole("button", { name: "Marcar como lido" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Ocultar da lista" })).toHaveCount(0);
  });
});
