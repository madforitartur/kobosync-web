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
