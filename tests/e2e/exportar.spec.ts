import { expect, test } from "@playwright/test";
import { mockApi } from "./mock";

const asAdmin = (page: import("@playwright/test").Page) => page.route("**/api/auth/status", (r) => r.fulfill({ json: { protected: true, user: { id: "admin", name: "Artur", role: "admin" } } }));

test.describe("computador", () => {
  test.use({ viewport: { width: 1280, height: 800 } });

  test("o administrador vê 'Exportar lista de livros' na barra lateral e nas definições", async ({ page }) => {
    await mockApi(page);
    await asAdmin(page);
    await page.goto("/");
    const link = page.getByRole("link", { name: "Exportar lista de livros" });
    await expect(link).toHaveAttribute("href", "/api/export?format=xlsx");
    await page.route("**/api/drive-folders**", (r) => r.fulfill({ json: { envFolders: [], folders: [], serviceEmail: "leitor@exemplo.iam.gserviceaccount.com" } }));
    await page.goto("/definicoes");
    await expect(page.getByRole("link", { name: "Excel (.xlsx)" })).toHaveAttribute("href", "/api/export?format=xlsx");
    await expect(page.getByRole("link", { name: "CSV" })).toHaveAttribute("href", "/api/export?format=csv");
  });

  test("um utilizador normal não vê a exportação", async ({ page }) => {
    await mockApi(page);
    await page.route("**/api/auth/status", (r) => r.fulfill({ json: { protected: true, user: { id: "u1", name: "Ana", role: "user" } } }));
    await page.goto("/");
    await expect(page.getByRole("link", { name: /Definições/ })).toBeVisible();
    await expect(page.getByRole("link", { name: "Exportar lista de livros" })).toHaveCount(0);
  });
});

test.describe("telemóvel", () => {
  test.use({ viewport: { width: 390, height: 780 }, hasTouch: true, isMobile: true });

  test("o menu hambúrguer tem a exportação", async ({ page }) => {
    await mockApi(page);
    await asAdmin(page);
    await page.goto("/");
    await page.getByRole("button", { name: "Abrir menu" }).click();
    await expect(page.getByRole("link", { name: "Exportar lista de livros" })).toHaveAttribute("href", "/api/export?format=xlsx");
  });
});
