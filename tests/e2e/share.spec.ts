import { expect, test } from "@playwright/test";
import { mockApi } from "./mock";

test.use({ viewport: { width: 1440, height: 900 } });

async function selectTwo(page: import("@playwright/test").Page) {
  await mockApi(page);
  await page.route("**/api/books/*/download", (r) => r.fulfill({ status: 200, contentType: "application/epub+zip", body: Buffer.alloc(500, 1) }));
  await page.goto("/");
  await page.getByRole("button", { name: "Opções de Livro 0", exact: true }).click();
  await page.getByRole("button", { name: "Adicionar à seleção" }).click();
  await page.getByRole("button", { name: "Opções de Livro 1", exact: true }).click();
  await page.getByRole("button", { name: "Adicionar à seleção" }).click();
}

test("partilha os livros selecionados com a partilha do sistema", async ({ page }) => {
  await page.addInitScript(() => {
    (window as unknown as { __shared: unknown }).__shared = null;
    navigator.canShare = () => true;
    navigator.share = async (d?: ShareData) => { (window as unknown as { __shared: unknown }).__shared = (d?.files ?? []).map((f) => ({ n: f.name, t: f.type, s: f.size })); };
  });
  await selectTwo(page);
  await page.getByRole("button", { name: /Partilhar \(WhatsApp/ }).first().click();
  await expect(page.getByText(/2 livros prontos/)).toBeVisible();
  await page.getByRole("button", { name: /Partilhar o ficheiro/ }).last().click();
  const shared = await page.evaluate(() => (window as unknown as { __shared: { n: string; t: string; s: number }[] }).__shared);
  expect(shared).toHaveLength(2);
  expect(shared[0].n).toMatch(/\.epub$/);
  expect(shared[0].t).toBe("application/epub+zip");
});

test("sem suporte de partilha de ficheiros mostra aviso e ZIP", async ({ page }) => {
  await page.addInitScript(() => { Object.defineProperty(navigator, "share", { value: undefined, configurable: true }); });
  await selectTwo(page);
  await page.getByRole("button", { name: /Partilhar \(WhatsApp/ }).first().click();
  await expect(page.getByText(/não permite partilhar ficheiros/)).toBeVisible();
  await expect(page.getByRole("button", { name: /Descarregar em ZIP/ })).toBeVisible();
});

test("partilha links temporários quando o ficheiro não pode ser partilhado", async ({ page }) => {
  await page.addInitScript(() => {
    (window as unknown as { __text: string }).__text = "";
    navigator.canShare = () => false;
    navigator.share = async (d?: ShareData) => { (window as unknown as { __text: string }).__text = d?.text ?? ""; };
  });
  await selectTwo(page);
  await page.route("**/api/share/links", (r) => r.fulfill({ json: { days: 7, links: [{ id: "b0", title: "Livro 0", url: "https://x.test/api/share/dl/t0" }, { id: "b1", title: "Livro 1", url: "https://x.test/api/share/dl/t1" }] } }));
  await page.getByRole("button", { name: /Partilhar \(WhatsApp/ }).first().click();
  await page.getByRole("button", { name: /Partilhar link/ }).click();
  await expect.poll(() => page.evaluate(() => (window as unknown as { __text: string }).__text)).toContain("https://x.test/api/share/dl/t1");
});

test("link de partilha inválido é recusado sem login", async ({ request }) => {
  const r = await request.get("/api/share/dl/abc.123.deadbeef");
  expect(r.status()).toBe(410);
});

test("gera um link de descarga em ZIP e mostra-o", async ({ page }) => {
  await selectTwo(page);
  let sent: unknown = null;
  await page.route("**/api/share/zip", (r) => { sent = r.request().postDataJSON(); return r.fulfill({ json: { url: "https://x.test/api/share/zip/t.1.s", count: 2, days: 7 } }); });
  await page.getByRole("button", { name: /Partilhar \(WhatsApp/ }).first().click();
  await page.getByRole("button", { name: /Gerar link de descarga em ZIP/ }).click();
  await expect(page.getByLabel("Link de descarga em ZIP")).toHaveValue("https://x.test/api/share/zip/t.1.s");
  await expect(page.getByRole("link", { name: /Descarregar agora/ })).toHaveAttribute("href", "https://x.test/api/share/zip/t.1.s");
  expect((sent as { ids: string[] }).ids).toHaveLength(2);
});

test("link ZIP inválido é recusado sem login", async ({ request }) => {
  expect((await request.get("/api/share/zip/abc.123.deadbeef")).status()).toBe(410);
});

test("na app Android o ZIP usa o link do servidor e não há partilha de ficheiro", async ({ page }) => {
  await page.addInitScript(() => { (window as unknown as { KoboAndroid: object }).KoboAndroid = { save: () => true }; navigator.canShare = () => true; navigator.share = async () => {}; });
  await selectTwo(page);
  const posted: string[][] = [];
  await page.route("**/api/share/zip", (r) => { posted.push(r.request().postDataJSON().ids); return r.fulfill({ json: { url: "/api/share/zip/t.1.s", count: 2, days: 7 } }); });
  await page.route("**/api/share/zip/t.1.s", (r) => r.fulfill({ status: 200, contentType: "application/zip", headers: { "Content-Disposition": 'attachment; filename="x.zip"' }, body: Buffer.alloc(300, 1) }));
  await page.getByRole("button", { name: /Partilhar \(WhatsApp/ }).first().click();
  await expect(page.getByRole("button", { name: /Partilhar o ficheiro/ })).toHaveCount(0);
  await page.getByRole("button", { name: /^Descarregar em ZIP/ }).click();
  await expect.poll(() => posted.length).toBe(1);
  expect(posted[0]).toHaveLength(2);
});

test("erro NotAllowedError na partilha sugere os links", async ({ page }) => {
  await page.addInitScript(() => {
    navigator.canShare = () => true;
    navigator.share = async () => { throw new DOMException("Permission denied", "NotAllowedError"); };
  });
  await selectTwo(page);
  await page.getByRole("button", { name: /Partilhar \(WhatsApp/ }).first().click();
  await expect(page.getByText(/2 livros prontos/)).toBeVisible();
  await page.getByRole("button", { name: /Partilhar o ficheiro/ }).last().click();
  await expect(page.getByText(/não deixou partilhar o ficheiro diretamente/)).toContainText("Partilhar link");
});
