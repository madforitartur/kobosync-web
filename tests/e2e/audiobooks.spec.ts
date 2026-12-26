import { expect, test } from "@playwright/test";
import { parseFeed, parseDuration } from "../../src/lib/audiobooks";
import { mockApi } from "./mock";

const XML = `<?xml version="1.0"?><rss xmlns:itunes="http://www.itunes.com/dtds/podcast-1.0.dtd"><channel>
<title>Livros para Ouvir</title><link>https://redcircle.com/shows/livros-para-ouvir</link>
<description><![CDATA[Produção de audiolivros]]></description><itunes:image href="https://media.redcircle.com/capa.jpg"/>
<item><title>Os Maias, Cap&#237;tulo XVI</title><guid isPermaLink="false">g-2</guid><pubDate>Thu, 15 Oct 2020 10:00:00 +0000</pubDate>
<description><![CDATA[<p>Obra de Eça de Queiroz</p> Advertising Inquiries: https://redcircle.com/brands]]></description>
<enclosure length="1" type="audio/mpeg" url="https://audio.redcircle.com/e2.mp3"/><itunes:duration>01:24:10</itunes:duration></item>
<item><title>A Relíquia, Capítulo I</title><guid>g-1</guid><enclosure url="https://audio.redcircle.com/e1.mp3" type="audio/mpeg"/><itunes:duration>2040</itunes:duration></item>
<item><title>Sem áudio</title></item></channel></rss>`;

test("parseFeed lê título, episódios, duração e limpa a descrição", () => {
  const s = parseFeed(XML);
  expect(s.title).toBe("Livros para Ouvir");
  expect(s.image).toBe("https://media.redcircle.com/capa.jpg");
  expect(s.episodes).toHaveLength(2);
  expect(s.episodes[0]).toMatchObject({ id: "g-2", title: "Os Maias, Capítulo XVI", audio: "https://audio.redcircle.com/e2.mp3", duration: 5050, description: "Obra de Eça de Queiroz" });
  expect(s.episodes[0].published).toBe("2020-10-15T10:00:00.000Z");
  expect(s.episodes[1].duration).toBe(2040);
  expect(parseDuration("24:10")).toBe(1450);
});

const SHOW = { title: "Livros para Ouvir", description: "", image: null, link: "https://redcircle.com/shows/livros-para-ouvir", episodes: [
  { id: "a", title: "Os Maias, Capítulo XVI", description: "Eça de Queiroz", audio: "/audio/a.mp3", duration: 5050, published: "2020-10-15T10:00:00.000Z", image: null },
  { id: "b", title: "A Relíquia, Capítulo I", description: "Eça de Queiroz", audio: "/audio/b.mp3", duration: 2040, published: "2021-05-13T10:00:00.000Z", image: null },
] };

test("a biblioteca tem o separador Audiobooks ao lado de EPUB e PDF", async ({ page }) => {
  await mockApi(page);
  await page.goto("/");
  const tab = page.getByRole("tab", { name: "Audiobooks" }).first();
  await expect(tab).toHaveAttribute("href", "/audiobooks");
});

test("página de audiobooks lista, pesquisa e toca", async ({ page }) => {
  await page.route("**/api/auth/status", (r) => r.fulfill({ json: { protected: false } }));
  await page.route("**/api/audiobooks", (r) => r.fulfill({ json: SHOW }));
  await page.addInitScript(() => {
    HTMLMediaElement.prototype.play = function () { this.dispatchEvent(new Event("play")); return Promise.resolve(); };
  });
  await page.goto("/audiobooks");
  await expect(page.getByText("Os Maias, Capítulo XVI")).toBeVisible();
  await expect(page.getByText("A Relíquia, Capítulo I")).toBeVisible();
  await page.getByLabel("Pesquisar audiobooks").fill("reliquia");
  await expect(page.getByText("Os Maias, Capítulo XVI")).toHaveCount(0);
  await page.getByRole("button", { name: /Ouvir: A Relíquia/ }).click();
  await expect(page.getByRole("button", { name: "Pausa" }).first()).toBeVisible();
  await expect(page.getByRole("button", { name: "Recuar 15 segundos" })).toBeVisible();
});

test("erro ao carregar mostra mensagem e permite tentar novamente", async ({ page }) => {
  await page.route("**/api/auth/status", (r) => r.fulfill({ json: { protected: false } }));
  let n = 0;
  await page.route("**/api/audiobooks", (r) => (n++ === 0 ? r.fulfill({ status: 502, json: { error: "x" } }) : r.fulfill({ json: SHOW })));
  await page.goto("/audiobooks");
  await expect(page.getByRole("alert").filter({ hasText: "Não foi possível" })).toBeVisible();
  await page.getByRole("button", { name: "Tentar novamente" }).click();
  await expect(page.getByText("Os Maias, Capítulo XVI")).toBeVisible();
});
