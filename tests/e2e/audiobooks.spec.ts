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

test("agrupa variações de títulos (A Abóbada) e ignora o Trailer", () => {
  const mk = (id: string, title: string, d: string) => ({ id, title, description: "", audio: `/a/${id}`, duration: 60, published: d, image: null });
  const eps = [
    mk("t", "Trailer", "2020-01-01"),
    mk("a3", "A Abóbada, Capítulo III", "2020-03-01"),
    mk("a1", "A Abóbada (Cap. I)", "2020-01-02"),
    mk("a2", "A Abóbada - Capítulo II - O cego", "2020-02-01"),
    mk("a4", "Capítulo IV - A Abóbada", "2020-04-01"),
    mk("a5", "A Abóbada 05", "2020-05-01"),
    mk("a6", "A Abóbada (6 de 7)", "2020-06-01"),
    mk("x", "Conto da Carochinha", "2020-07-01"),
  ];
  const st = groupStories(eps);
  expect(st.map((x) => x.title)).toEqual(["A Abóbada", "Conto da Carochinha"]);
  expect(st[0].episodes.map((e) => e.id)).toEqual(["a1", "a2", "a3", "a4", "a5", "a6"]);
  expect(st.flatMap((x) => x.episodes).some((e) => e.id === "t")).toBe(false);
});

test("episódios sem número que começam pelas mesmas palavras ficam juntos", () => {
  const mk = (id: string, title: string, d: string) => ({ id, title, description: "", audio: `/a/${id}`, duration: 60, published: d, image: null });
  const st = groupStories([mk("1", "A Abóbada - O Cego", "2020-01-01"), mk("2", "A Abóbada - O Mestre", "2020-02-01"), mk("3", "A Abóbada - O Fim", "2020-03-01")]);
  expect(st).toHaveLength(1);
  expect(st[0].title).toBe("A Abóbada");
  expect(st[0].episodes.map((e) => e.id)).toEqual(["1", "2", "3"]); // pela data
});

test("fontes extra: só endereços públicos e ler páginas com ligações de áudio / feed", async () => {
  const { validSourceUrl, scrapeSource } = await import("../../src/lib/audiobooks");
  expect(validSourceUrl("https://exemplo.pt/audio")).not.toBeNull();
  for (const bad of ["http://localhost/x", "http://127.0.0.1/", "http://10.0.0.5/", "http://192.168.1.2/", "http://169.254.169.254/latest", "ftp://x.pt/a", "https://u:p@x.pt/", "javascript:alert(1)", "nada"]) {
    expect(validSourceUrl(bad), bad).toBeNull();
  }
  const pages: Record<string, { body: string; type?: string }> = {
    "https://site.pt/livros": { body: `<html><head><meta property="og:image" content="/capa.jpg"></head><body>
      <a href="/audio/o-cego-01.mp3">Capítulo I - O cego</a> <a href="https://cdn.site.pt/x/02.mp3?dl=1">Capítulo II</a>
      <a href="/audio/trailer.mp3">Trailer</a> <a href="/outra.html">outra</a><audio src="/audio/03.mp3"></audio></body></html>` },
    "https://feed.pt/p": { body: `<html><head><link rel="alternate" type="application/rss+xml" href="/rss.xml"></head></html>` },
    "https://feed.pt/rss.xml": { body: `<rss><channel><title>P</title><item><title>Ep 1</title><enclosure url="https://feed.pt/1.mp3"/></item></channel></rss>`, type: "application/rss+xml" },
  };
  const real = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const p = pages[String(input)];
    if (!p) return new Response("nope", { status: 404 });
    return new Response(p.body, { status: 200, headers: { "content-type": p.type ?? "text/html" } });
  }) as typeof fetch;
  try {
    const a = await scrapeSource("https://site.pt/livros", "Site");
    expect(a.map((e) => e.title)).toEqual(["Capítulo I - O cego", "Capítulo II", "03"]);
    expect(a[0].audio).toBe("https://site.pt/audio/o-cego-01.mp3");
    expect(a[0].image).toBe("https://site.pt/capa.jpg");
    expect(a[0].source).toBe("Site");
    const b = await scrapeSource("https://feed.pt/p");
    expect(b.map((e) => e.audio)).toEqual(["https://feed.pt/1.mp3"]);
  } finally { globalThis.fetch = real; }
});

test("a página tem ícone novo e o Trailer não aparece", async ({ page }) => {
  await page.route("**/api/auth/status", (r) => r.fulfill({ json: { protected: false } }));
  await page.route("**/api/audiobooks", (r) => r.fulfill({ json: { ...SHOW, episodes: [...SHOW.episodes, ep("t", "Trailer", "2020-01-01")] } }));
  await page.goto("/audiobooks");
  await expect(page.locator("header span[aria-hidden='true'] svg")).toBeVisible();
  await expect(page.getByRole("button", { name: /Trailer/ })).toHaveCount(0);
});

test("administrador adiciona e remove uma página de audiobooks nas Definições", async ({ page }) => {
  let list: { url: string; label?: string }[] = [];
  await page.route("**/api/auth/status", (r) => r.fulfill({ json: { protected: true, user: { id: "a", name: "A", role: "admin" } } }));
  await page.route("**/api/users", (r) => r.fulfill({ json: { users: [{ id: "a", name: "A", role: "admin" }] } }));
  await page.route("**/api/drive-folders**", (r) => r.fulfill({ json: { envFolders: [], folders: [], serviceEmail: "x@y" } }));
  await page.route("**/api/audiobooks/sources**", async (r) => {
    const m = r.request().method();
    if (m === "POST") { const b = r.request().postDataJSON(); list = [{ url: b.url, label: b.label }]; return r.fulfill({ json: { sources: list, found: 4 } }); }
    if (m === "DELETE") { list = []; return r.fulfill({ json: { sources: [] } }); }
    return r.fulfill({ json: { sources: list } });
  });
  page.on("dialog", (d) => d.accept());
  await page.goto("/definicoes");
  await expect(page.getByText("Ainda não há páginas extra.")).toBeVisible();
  await page.getByLabel("Endereço da página de audiobooks").fill("https://site.pt/livros");
  await page.getByLabel("Nome da página de audiobooks").fill("Site");
  await page.getByRole("button", { name: /Adicionar e procurar/ }).click();
  await expect(page.getByText("4 audiobooks encontrados")).toBeVisible();
  await expect(page.getByText("https://site.pt/livros")).toBeVisible();
  await page.getByRole("button", { name: "Remover Site" }).click();
  await expect(page.getByText("Ainda não há páginas extra.")).toBeVisible();
});

test("parseFeed ignora o trailer (título ou episodeType)", () => {
  const xml = `<rss xmlns:itunes="x"><channel><title>P</title>
    <item><title>Trailer</title><enclosure url="https://a/t.mp3"/></item>
    <item><title>Apresentação</title><itunes:episodeType>trailer</itunes:episodeType><enclosure url="https://a/t2.mp3"/></item>
    <item><title>Os Maias, Capítulo I</title><enclosure url="https://a/1.mp3"/></item></channel></rss>`;
  expect(parseFeed(xml).episodes.map((e) => e.title)).toEqual(["Os Maias, Capítulo I"]);
});

test("na app Android o som passa pelo leitor nativo (lista de reprodução, estado e posições)", async ({ page }) => {
  await page.addInitScript(() => {
    const w = window as unknown as { __calls: string[]; __state: object; KoboAndroid: object };
    w.__calls = [];
    w.__state = { empty: true };
    w.KoboAndroid = {
      audioAvailable: () => true,
      audioLoad: (j: string) => {
        const o = JSON.parse(j);
        w.__calls.push(`load:${o.items.map((x: { id: string; startMs: number }) => `${x.id}@${x.startMs}`).join(",")}`);
        w.__state = { empty: false, id: o.items[0].id, playing: true, pos: o.startMs + 30000, dur: 600000, speed: 1 };
      },
      audioToggle: () => { const s = w.__state as { playing: boolean }; s.playing = !s.playing; w.__calls.push(s.playing ? "play" : "pause"); },
      audioSetSpeed: () => {}, audioSeekBy: (ms: number) => w.__calls.push(`by:${ms}`), audioSeekTo: () => {}, audioNext: () => {}, audioPrev: () => {},
      audioState: () => JSON.stringify(w.__state),
      audioSavedPositions: () => JSON.stringify({ m2: { pos: 120000, dur: 600000, ts: Date.now(), done: false } }),
    };
    HTMLMediaElement.prototype.play = function () { w.__calls.push("html-play"); return Promise.resolve(); };
  });
  await page.route("**/api/auth/status", (r) => r.fulfill({ json: { protected: false } }));
  await page.route("**/api/audiobooks", (r) => r.fulfill({ json: SHOW }));
  await page.goto("/audiobooks");
  await page.getByRole("button", { name: "Abrir Os Maias" }).click();
  // a posição guardada pelo leitor nativo aparece no episódio
  await expect(page.getByText("Ouvido até 2:00 de 10:00")).toBeVisible();
  await page.getByRole("button", { name: /Ouvir: Os Maias, Capítulo II$/ }).click();
  const calls = () => page.evaluate(() => (window as unknown as { __calls: string[] }).__calls);
  await expect.poll(calls).toContain("load:m2@120000,m10@0,m16@0");
  expect(await calls()).not.toContain("html-play");
  await expect(page.getByRole("button", { name: "Pausa" }).first()).toBeVisible();
  await page.getByRole("button", { name: "Avançar 30 segundos" }).click();
  await expect.poll(calls).toContain("by:30000");
  await page.getByRole("button", { name: "Pausa" }).first().click();
  await expect.poll(calls).toContain("pause");
});

test("a posição de cada episódio é gravada e mostrada na lista de episódios", async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem("kobosync:audio-progress", JSON.stringify({
      m2: { pos: 600, dur: 600, ts: 1, done: true, title: "Os Maias, Capítulo II", story: "Os Maias", storyTitle: "Os Maias", n: 1 },
      m10: { pos: 150, dur: 600, ts: 2, title: "Os Maias, Capítulo X", story: "Os Maias", storyTitle: "Os Maias", n: 2 },
    }));
  });
  await page.route("**/api/auth/status", (r) => r.fulfill({ json: { protected: false } }));
  await page.route("**/api/audiobooks", (r) => r.fulfill({ json: SHOW }));
  await page.goto("/audiobooks");
  await expect(page.getByRole("button", { name: "Abrir Os Maias" })).toContainText("2 episódios ouvidos");
  await page.getByRole("button", { name: "Abrir Os Maias" }).click();
  await expect(page.getByText("Ouvido até 2:30 de 10:00")).toBeVisible();
  await expect(page.getByRole("progressbar", { name: "Progresso de audição" })).toHaveAttribute("aria-valuenow", "25");
  await expect(page.getByText(/^Ouvido · /)).toBeVisible();
});

test("tocar no browser grava a posição do episódio", async ({ page }) => {
  await page.addInitScript(() => {
    let paused = true;
    HTMLMediaElement.prototype.play = function () { paused = false; Object.defineProperty(this, "currentTime", { value: 75, configurable: true }); this.dispatchEvent(new Event("play")); return Promise.resolve(); };
    HTMLMediaElement.prototype.pause = function () { paused = true; this.dispatchEvent(new Event("pause")); };
    Object.defineProperty(HTMLMediaElement.prototype, "paused", { get: () => paused });
  });
  await page.route("**/api/auth/status", (r) => r.fulfill({ json: { protected: false } }));
  await page.route("**/api/audiobooks", (r) => r.fulfill({ json: SHOW }));
  await page.goto("/audiobooks");
  await page.getByRole("button", { name: "Abrir Os Maias" }).click();
  await page.getByRole("button", { name: /Ouvir: Os Maias, Capítulo X$/ }).click();
  await page.getByRole("button", { name: "Pausa" }).first().click();
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem("kobosync:audio-progress") || "{}"));
  expect(saved.m10).toMatchObject({ pos: 75, story: "os maias", n: 2, title: "Os Maias, Capítulo X" });
});

test("a aba Leitura lista os audiobooks em curso e abre a história", async ({ page }) => {
  await mockApi(page);
  await page.addInitScript(() => {
    localStorage.setItem("kobosync:audio-progress", JSON.stringify({
      m10: { pos: 150, dur: 600, ts: Date.now(), title: "Os Maias, Capítulo X", story: "os maias", storyTitle: "Os Maias", n: 2 },
      r1: { pos: 590, dur: 600, ts: Date.now(), done: true, title: "A Relíquia, Capítulo I", story: "a relíquia", storyTitle: "A Relíquia", n: 1 },
    }));
  });
  await page.goto("/?view=reading");
  const link = page.getByRole("link", { name: "Continuar a ouvir Os Maias" });
  await expect(link).toBeVisible();
  await expect(link).toContainText("Episódio 2");
  await expect(link).toContainText("Ouvido até 2:30 de 10:00");
  await expect(page.getByRole("link", { name: "Continuar a ouvir A Relíquia" })).toHaveCount(0);
  await expect(page.getByText("Ainda não estás a ler nada")).toHaveCount(0);
  await expect(link).toHaveAttribute("href", "/audiobooks#os%20maias");
});

test("mergeAudio fica com a posição mais recente e storiesInProgress ignora o que está acabado", async () => {
  const { mergeAudio, storiesInProgress } = await import("../../src/lib/audio-progress");
  const base = { dur: 600, title: "t", story: "S", storyTitle: "S", n: 1 };
  const m = mergeAudio({ a: { ...base, pos: 10, ts: 1 }, b: { ...base, pos: 5, ts: 9 } }, { a: { ...base, pos: 200, ts: 5 }, b: { ...base, pos: 1, ts: 2 } });
  expect(m.a.pos).toBe(200);
  expect(m.b.pos).toBe(5);
  expect(storiesInProgress({ a: { ...base, pos: 200, ts: 5 } })).toHaveLength(1);
  expect(storiesInProgress({ a: { ...base, pos: 599, ts: 5 } })).toHaveLength(0);
  expect(storiesInProgress({ a: { ...base, pos: 200, ts: 5, removed: true } })).toHaveLength(0);
});
