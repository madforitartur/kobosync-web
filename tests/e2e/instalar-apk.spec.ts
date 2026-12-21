import { expect, test } from "@playwright/test";
import { mockApi } from "./mock";

const ANDROID_UA = "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Mobile Safari/537.36";
const APK = "/api/app/apk";

async function setup(page: import("@playwright/test").Page) {
  await mockApi(page);
  await page.route("**/api/users", (r) => r.fulfill({ json: { users: [] } }));
  await page.route("**/api/app/apk/info", (r) => r.fulfill({ json: { version: "1.0.7", size: 4_404_019 } }));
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
    expect(await page.content()).not.toMatch(/github/i); // o utilizador não vê onde está alojado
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
    await page.route("**/api/app/apk/info", (r) => r.abort());
    await page.goto("/definicoes");
    await expect(page.getByRole("link", { name: "Instalar a app (APK)" })).toBeVisible();
    await ctx.close();
  });
});

test.describe("entrega do APK (servidor)", () => {
  test("transmite o ficheiro com nome KoboSync.apk e sem revelar a origem", async () => {
    const { GET } = await import("../../src/app/api/app/apk/route");
    const realFetch = globalThis.fetch;
    let asked = "";
    globalThis.fetch = (async (url: string) => { asked = String(url); return new Response(new Uint8Array([80, 75, 3, 4]), { status: 200, headers: { "content-length": "4" } }); }) as typeof fetch;
    try {
      const res = await GET();
      expect(res.status).toBe(200);
      expect(asked).toContain("/releases/latest/download/KoboSync.apk");
      expect(res.headers.get("content-disposition")).toBe('attachment; filename="KoboSync.apk"');
      expect(res.headers.get("content-type")).toBe("application/vnd.android.package-archive");
      expect([...res.headers.values()].join(" ")).not.toMatch(/github/i);
      expect(new Uint8Array(await res.arrayBuffer())).toEqual(new Uint8Array([80, 75, 3, 4]));
    } finally { globalThis.fetch = realFetch; }
  });

  test("se o GitHub falhar devolve erro amigável (sem detalhes da origem)", async () => {
    const { GET } = await import("../../src/app/api/app/apk/route");
    const realFetch = globalThis.fetch;
    globalThis.fetch = (async () => new Response("nope", { status: 404 })) as typeof fetch;
    try {
      const res = await GET();
      expect(res.status).toBe(502);
      expect(JSON.stringify(await res.json())).not.toMatch(/github/i);
    } finally { globalThis.fetch = realFetch; }
  });
});
