import { expect, test } from "@playwright/test";
import { mockApi } from "./mock";

const ANDROID_UA = "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Mobile Safari/537.36";
const APK = "https://github.com/madforitartur/kobosync-web/releases/latest/download/KoboSync.apk";

async function setup(page: import("@playwright/test").Page) {
  await mockApi(page);
  await page.route("**/api/users", (r) => r.fulfill({ json: { users: [] } }));
  await page.route("https://api.github.com/**", (r) => r.fulfill({ json: { tag_name: "android-1.0.7", assets: [{ name: "KoboSync.apk", size: 4_404_019 }] } }));
}

test.describe("instalar a app Android nas Definições", () => {
  test("num Android no browser mostra o botão com o link do GitHub e a versão", async ({ browser }) => {
    const ctx = await browser.newContext({ userAgent: ANDROID_UA, viewport: { width: 412, height: 915 } });
    const page = await ctx.newPage();
    await setup(page);
    await page.goto("/definicoes");
    const link = page.getByRole("link", { name: /Instalar a app \(APK\)/ });
    await expect(link).toBeVisible();
    await expect(link).toHaveAttribute("href", APK);
    await expect(link).toContainText("1.0.7");
    await expect(link).toContainText("4,2 MB");
    await ctx.close();
  });

  test("dentro da app Android (APK) o botão não aparece", async ({ browser }) => {
    const ctx = await browser.newContext({ userAgent: ANDROID_UA });
    const page = await ctx.newPage();
    await setup(page);
    await page.addInitScript(() => { (window as unknown as { KoboAndroid: object }).KoboAndroid = {}; });
    await page.goto("/definicoes");
    await expect(page.getByRole("heading", { name: "Definições" })).toBeVisible();
    await expect(page.getByRole("link", { name: /Instalar a app/ })).toHaveCount(0);
    await ctx.close();
  });

  test("no computador (não Android) o botão não aparece", async ({ page }) => {
    await setup(page);
    await page.goto("/definicoes");
    await expect(page.getByRole("heading", { name: "Definições" })).toBeVisible();
    await expect(page.getByRole("link", { name: /Instalar a app/ })).toHaveCount(0);
  });

  test("se o GitHub não responder, o botão aparece na mesma", async ({ browser }) => {
    const ctx = await browser.newContext({ userAgent: ANDROID_UA });
    const page = await ctx.newPage();
    await setup(page);
    await page.route("https://api.github.com/**", (r) => r.abort());
    await page.goto("/definicoes");
    await expect(page.getByRole("link", { name: "Instalar a app (APK)" })).toBeVisible();
    await ctx.close();
  });
});
