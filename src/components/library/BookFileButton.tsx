"use client";

import { useEffect, useState, type ReactNode } from "react";
import { Loader2 } from "lucide-react";
import { canShareFiles, prepareShare, shareableFiles } from "@/lib/kobo-export";
import type { Book } from "@/types/library";

/** App instalada no ecrã principal do iPhone/iPad? Aí as janelas e descargas do browser não funcionam bem. */
export function isIosStandalone(): boolean {
  if (typeof window === "undefined") return false;
  const ios = /iPhone|iPad|iPod/i.test(navigator.userAgent);
  const standalone = (navigator as unknown as { standalone?: boolean }).standalone === true || window.matchMedia("(display-mode: standalone)").matches;
  return ios && standalone;
}

type Props = {
  books: Book[];
  /** link normal de descarga (todos os outros casos) */
  href: string;
  className: string;
  children: ReactNode;
  onDone?: () => void;
};

/**
 * Descarregar livro(s). No iPhone com a app instalada abre a folha de partilha do sistema com o ficheiro
 * (Guardar em Ficheiros, Abrir em Livros, …): o ficheiro é preparado antes do toque, porque o iOS só deixa
 * partilhar durante o próprio toque. Nos restantes casos é um link normal numa nova janela.
 */
export function BookFileButton({ books, href, className, children, onDone }: Props) {
  const [ios, setIos] = useState(false);
  const [files, setFiles] = useState<File[] | null>(null);
  const [failed, setFailed] = useState(false);
  const key = books.map((b) => b.id).join(",");

  useEffect(() => {
    if (!isIosStandalone() || !canShareFiles()) return;
    setIos(true);
    setFiles(null);
    setFailed(false);
    let alive = true;
    prepareShare(books, () => {}).then((r) => {
      if (!alive) return;
      const ok = r.files.length ? shareableFiles(r.files) : null;
      if (ok) setFiles(ok); else setFailed(true);
    });
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  if (!ios || failed) {
    return <a href={href} target="_blank" rel="noopener noreferrer" onClick={onDone} className={className}>{children}</a>;
  }
  if (!files) {
    return <button disabled className={`${className} opacity-60`}><Loader2 size={16} className="animate-spin" /> A preparar o ficheiro…</button>;
  }
  return (
    <button
      className={className}
      onClick={() => {
        navigator.share({ files }).catch((e) => {
          if (!(e instanceof Error && e.name === "AbortError")) window.open(href, "_blank");
        });
        onDone?.();
      }}
    >
      {children}
    </button>
  );
}
