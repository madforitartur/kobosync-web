import { expect, test } from "@playwright/test";
import { parseFeed, parseDuration } from "../../src/lib/audiobooks";
import { groupStories, parseEpisodeTitle } from "../../src/lib/audiobook-groups";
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

const ep = (id: string, title: string, published: string, duration = 600) => ({ id, title, description: "", audio: `/audio/${id}.mp3`, duration, published, image: null });
const SHOW = { title: "Livros para Ouvir", description: "", image: null, link: "https://redcircle.com/shows/livros-para-ouvir", episodes: [
  // o feed vem do mais recente para o mais antigo e fora de ordem
  ep("m16", "Os Maias, Capítulo XVI", "2020-10-15T10:00:00.000Z"),
  ep("m2", "Os Maias, Capítulo II", "2020-03-01T10:00:00.000Z"),
  ep("m10", "Os Maias, Capítulo X", "2020-06-01T10:00:00.000Z"),
  ep("r2b", "A Relíquia, Capítulo II, (segunda parte)", "2021-06-12T10:00:00.000Z"),
  ep("r2a", "A Relíquia, Capítulo II, (primeira parte)", "2021-05-29T10:00:00.000Z"),
  ep("r1a", "A Relíquia, Capítulo I, (primeira parte)", "2021-05-13T10:00:00.000Z"),
] };

test("agrupa por história e ordena do primeiro ao último episódio", () => {
  expect(parseEpisodeTitle("O Primo Basílio, Capítulo XVI (último)").story).toBe("O Primo Basílio");
  expect(parseEpisodeTitle("Conto Qualquer").order).toBeNull();
  const st = groupStories(SHOW.episodes);
  expect(st.map((x) => x.title)).toEqual(["A Relíquia", "Os Maias"]);
  expect(st[0].episodes.map((e) => e.id)).toEqual(["r1a", "r2a", "r2b"]);
  expect(st[1].episodes.map((e) => e.id)).toEqual(["m2", "m10", "m16"]);
});

test("a biblioteca tem o separador Audiobooks ao lado de EPUB e PDF", async ({ page }) => {
  await mockApi(page);
  await page.goto("/");
  const tab = page.getByRole("tab", { name: "Audiobooks" }).first();
  await expect(tab).toHaveAttribute("href", "/audiobooks");
});

test("página de audiobooks: histórias, abrir uma, episódios por ordem, tocar e voltar", async ({ page }) => {
  await page.route("**/api/auth/status", (r) => r.fulfill({ json: { protected: false } }));
  await page.route("**/api/audiobooks", (r) => r.fulfill({ json: SHOW }));
  await page.addInitScript(() => {
    HTMLMediaElement.prototype.play = function () { this.dispatchEvent(new Event("play")); return Promise.resolve(); };
  });
  await page.goto("/audiobooks");
  await expect(page.getByRole("button", { name: "Abrir Os Maias" })).toContainText("3 episódios");
  await expect(page.getByText("Os Maias, Capítulo II")).toHaveCount(0); // só as histórias
  await page.getByLabel("Pesquisar audiobooks").fill("reliquia");
  await expect(page.getByRole("button", { name: "Abrir Os Maias" })).toHaveCount(0);
  await page.getByLabel("Pesquisar audiobooks").fill("");
  await page.getByRole("button", { name: "Abrir Os Maias" }).click();
  const titles = page.locator("ol li p.font-bold");
  await expect(titles).toHaveText(["Os Maias, Capítulo II", "Os Maias, Capítulo X", "Os Maias, Capítulo XVI"]);
  await page.getByRole("button", { name: /Ouvir: Os Maias, Capítulo X$/ }).click();
  await expect(page.getByRole("button", { name: "Recuar 15 segundos" })).toBeVisible();
  await page.goBack();
  await expect(page.getByRole("button", { name: "Abrir A Relíquia" })).toBeVisible();
});

test("erro ao carregar mostra mensagem e permite tentar novamente", async ({ page }) => {
  await page.route("**/api/auth/status", (r) => r.fulfill({ json: { protected: false } }));
  let n = 0;
  await page.route("**/api/audiobooks", (r) => (n++ === 0 ? r.fulfill({ status: 502, json: { error: "x" } }) : r.fulfill({ json: SHOW })));
  await page.goto("/audiobooks");
  await expect(page.getByRole("alert").filter({ hasText: "Não foi possível" })).toBeVisible();
  await page.getByRole("button", { name: "Tentar novamente" }).click();
  await expect(page.getByRole("button", { name: "Abrir Os Maias" })).toBeVisible();
});

test("no telemóvel o seletor EPUB/PDF/Audiobooks fica na linha abaixo do título", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 780 });
  await mockApi(page);
  await page.goto("/");
  const h1 = (await page.locator("main h1").first().boundingBox())!;
  const sw = (await page.getByRole("tablist", { name: "Tipo de livros" }).first().boundingBox())!;
  expect(sw.y).toBeGreaterThanOrEqual(h1.y + h1.height - 1);
  const title = await page.locator("main h1").first().evaluate((e) => e.scrollWidth <= e.clientWidth);
  expect(title).toBe(true); // "Biblioteca" já não fica cortada
});
