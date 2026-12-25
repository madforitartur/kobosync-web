import { test, expect } from "@playwright/test";

test.use({ userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148", viewport: { width: 390, height: 780 }, hasTouch: true });

async function swipe(page: import("@playwright/test").Page, fromX: number, toX: number) {
  await page.evaluate(([a, b]) => {
    const mk = (type: string, x: number) => {
      const t = new Touch({ identifier: 1, target: document.body, clientX: x, clientY: 300 });
      window.dispatchEvent(new TouchEvent(type, { touches: type === "touchend" ? [] : [t], changedTouches: [t], bubbles: true }));
    };
    mk("touchstart", a); mk("touchend", b);
  }, [fromX, toX]);
}

test.describe("deslizar para voltar (app instalada no iPhone)", () => {
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => Object.defineProperty(navigator, "standalone", { value: true }));
    await page.route("**/api/auth/status", (r) => r.fulfill({ json: { protected: false, user: { id: "admin", name: "A", role: "admin" } } }));
    await page.route("**/api/**", (r) => (r.request().url().includes("/api/auth/status") ? r.fallback() : r.fulfill({ json: {} })));
  });

  test("deslizar a partir da margem esquerda volta à página anterior", async ({ page }) => {
    await page.goto("/");
    await page.goto("/offline");
    await page.waitForLoadState("networkidle");
    await swipe(page, 5, 200);
    await expect(page).toHaveURL(/\/$/);
  });

  test("deslizar a meio do ecrã não faz nada", async ({ page }) => {
    await page.goto("/");
    await page.goto("/offline");
    await page.waitForLoadState("networkidle");
    await swipe(page, 150, 300);
    await expect(page).toHaveURL(/\/offline$/);
  });

  test("o botão de voltar respeita a zona segura do topo", async ({ page }) => {
    await page.goto("/offline");
    await page.waitForLoadState("networkidle");
    const pad = await page.locator("main").evaluate((m) => getComputedStyle(m).paddingTop);
    expect(parseFloat(pad)).toBeGreaterThanOrEqual(24);
  });
});

test("na app instalada no iPhone 'Descarregar EPUB' abre a folha de partilha com o ficheiro", async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "standalone", { value: true });
    navigator.canShare = () => true;
    (window as unknown as { __shared: unknown[] }).__shared = [];
    navigator.share = async (d?: ShareData) => { (window as unknown as { __shared: unknown[] }).__shared.push(d?.files?.map((f) => f.name)); };
  });
  await page.route("**/api/auth/status", (r) => r.fulfill({ json: { protected: false } }));
  await page.route(/\/api\/books(\?|$)/, (r) => r.fulfill({ json: { books: [{ id: "b1", title: "Dom Casmurro", author: "Machado", cover_url: null, filesize: 100, created_at: "2026-01-01" }], total: 1 } }));
  await page.route("**/api/books/b1/download", (r) => r.fulfill({ status: 200, contentType: "application/epub+zip", body: Buffer.alloc(500, 1) }));
  await page.route("**/api/**", (r) => r.fallback());
  await page.goto("/");
  await page.getByRole("button", { name: "Opções de Dom Casmurro", exact: true }).click();
  const btn = page.getByRole("button", { name: /Descarregar EPUB/ });
  await expect(btn).toBeVisible();
  await btn.click();
  await expect.poll(() => page.evaluate(() => (window as unknown as { __shared: unknown[] }).__shared.length)).toBe(1);
  expect(await page.evaluate(() => (window as unknown as { __shared: string[][] }).__shared[0])).toEqual(["Dom Casmurro_Machado.epub"]);
});
