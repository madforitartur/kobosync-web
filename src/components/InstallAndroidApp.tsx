"use client";

import { useEffect, useState } from "react";
import { Download, Smartphone } from "lucide-react";

const REPO = "madforitartur/kobosync-web";
/** Link fixo para o APK da última versão publicada (Release) no GitHub. */
export const APK_URL = `https://github.com/${REPO}/releases/latest/download/KoboSync.apk`;

type Latest = { version: string; size: number | null };

/** Dentro do invólucro Android (APK) a app já está instalada: o Capacitor e a ponte de ficheiros existem. */
function insideApk() {
  const w = window as unknown as { Capacitor?: { isNativePlatform?: () => boolean }; KoboAndroid?: unknown };
  return !!w.KoboAndroid || !!w.Capacitor?.isNativePlatform?.();
}

/** Mostra como instalar a app Android (APK) a quem usa um Android e ainda não está dentro dela. */
export function InstallAndroidApp() {
  const [show, setShow] = useState(false);
  const [latest, setLatest] = useState<Latest | null>(null);

  useEffect(() => {
    if (!/Android/i.test(navigator.userAgent) || insideApk()) return;
    setShow(true);
    // Versão e tamanho (opcional: se o GitHub não responder, o botão funciona na mesma).
    fetch(`https://api.github.com/repos/${REPO}/releases/latest`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (!d) return;
        const asset = (d.assets ?? []).find((a: { name: string }) => a.name === "KoboSync.apk");
        setLatest({ version: String(d.tag_name ?? "").replace(/^android-/, ""), size: asset?.size ?? null });
      })
      .catch(() => {});
  }, []);

  if (!show) return null;
  const mb = latest?.size ? ` · ${(latest.size / 1048576).toFixed(1).replace(".", ",")} MB` : "";

  return (
    <section aria-label="Instalar a app Android" className="mt-6 rounded-2xl border border-outline-variant bg-surface-container-low p-5">
      <p className="flex items-center gap-2 text-xs font-bold uppercase tracking-widest text-on-surface-variant"><Smartphone size={14} /> App Android</p>
      <p className="mt-2 text-sm text-on-surface">Instala o KoboSync como aplicação no teu telemóvel Android. Se já a tens instalada, abre-a a partir do ecrã inicial e ignora este passo.</p>
      <a
        href={APK_URL} rel="noopener noreferrer"
        className="mt-3 inline-flex items-center justify-center gap-2 rounded-lg bg-primary px-4 py-2.5 text-sm font-bold text-on-primary"
      >
        <Download size={16} /> Instalar a app (APK){latest?.version ? ` · ${latest.version}` : ""}{mb}
      </a>
      <ol className="mt-3 list-decimal space-y-1 pl-5 text-xs text-on-surface-variant">
        <li>Abre o ficheiro descarregado (nas notificações ou na app Ficheiros).</li>
        <li>Se o Android pedir, permite “Instalar apps desconhecidas” para o Chrome ou para a app Ficheiros.</li>
        <li>Carrega em Instalar e abre o KoboSync.</li>
      </ol>
    </section>
  );
}
