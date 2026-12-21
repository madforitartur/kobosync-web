/** Onde está publicado o APK. Fica só no servidor: os utilizadores nunca veem este endereço. */
export const APK_REPO = process.env.APK_RELEASE_REPO || "madforitartur/kobosync-web";
export const APK_DOWNLOAD_URL = `https://github.com/${APK_REPO}/releases/latest/download/KoboSync.apk`;

export type ApkInfo = { version: string; size: number | null };

let cache: { at: number; info: ApkInfo | null } | null = null;
const TTL_MS = 10 * 60_000;

/** Versão e tamanho da última release (cache de 10 min no servidor). */
export async function getApkInfo(): Promise<ApkInfo | null> {
  if (cache && Date.now() - cache.at < TTL_MS) return cache.info;
  let info: ApkInfo | null = null;
  try {
    const r = await fetch(`https://api.github.com/repos/${APK_REPO}/releases/latest`, { headers: { Accept: "application/vnd.github+json" }, cache: "no-store" });
    if (r.ok) {
      const d = await r.json();
      const asset = (d.assets ?? []).find((a: { name: string }) => a.name === "KoboSync.apk");
      if (asset) info = { version: String(d.tag_name ?? "").replace(/^android-/, ""), size: typeof asset.size === "number" ? asset.size : null };
    }
  } catch {
    info = null;
  }
  cache = { at: Date.now(), info };
  return info;
}
