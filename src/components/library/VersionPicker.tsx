"use client";

import { useEffect, useState } from "react";
import { BookOpen, Layers } from "lucide-react";
import { Modal } from "./Modal";
import { cleanBookTitle } from "@/lib/book-title";
import type { Book } from "@/types/library";

type Version = { id: string; title: string; author: string | null; filesize: number | null; created_at: string | null; cover_url: string | null; folder: string | null };

const mb = (n: number | null) => (n ? `${(n / 1048576).toFixed(1).replace(".", ",")} MB` : "tamanho desconhecido");
const day = (s: string | null) => (s ? new Date(s).toLocaleDateString("pt-PT") : null);

type Props = { book: Book | null; touch: boolean; onClose: () => void; onRead: (id: string) => void };

/** Livro com mais de uma versão ativa: mostra todas e deixa escolher qual ler. */
export function VersionPicker({ book, touch, onClose, onRead }: Props) {
  const [versions, setVersions] = useState<Version[] | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setVersions(null);
    setFailed(false);
    if (!book) return;
    let alive = true;
    fetch(`/api/books/${book.id}/versions`)
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .then((d) => { if (alive) setVersions(d.versions ?? []); })
      .catch(() => { if (alive) setFailed(true); });
    return () => { alive = false; };
  }, [book]);

  return (
    <Modal open={!!book} onClose={onClose} touch={touch} title="Escolher versão">
      {book && (
        <div>
          <p className="flex items-center gap-2 text-sm text-on-surface-variant">
            <Layers size={16} className="shrink-0 text-primary" />
            “{cleanBookTitle(book.title)}” tem mais de uma versão ativa na aplicação. Escolhe qual queres ler.
          </p>
          {failed && <p role="alert" className="mt-4 text-sm font-semibold text-error">Não foi possível carregar as versões.</p>}
          {!versions && !failed && <p className="mt-4 text-sm text-on-surface-variant">A carregar…</p>}
          <ul className="mt-4 space-y-2">
            {versions?.map((v, i) => (
              <li key={v.id} className={`flex items-center gap-3 rounded-xl border p-2.5 ${v.id === book.id ? "border-primary bg-surface-container-low" : "border-outline-variant"}`}>
                {v.cover_url ? <img src={v.cover_url} alt="" className="h-16 w-11 shrink-0 rounded object-cover" loading="lazy" /> : <div className="h-16 w-11 shrink-0 rounded bg-surface-container" />}
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-bold text-primary">Versão {i + 1}{v.id === book.id ? " · a que abriste" : ""}</p>
                  <p className="truncate text-xs text-on-surface-variant">{cleanBookTitle(v.title)}</p>
                  <p className="mt-0.5 text-[11px] text-on-surface-variant">{[mb(v.filesize), v.folder, day(v.created_at) ? `adicionado a ${day(v.created_at)}` : null].filter(Boolean).join(" · ")}</p>
                </div>
                <button onClick={() => { onClose(); onRead(v.id); }} className="flex shrink-0 items-center gap-1.5 rounded-lg bg-primary px-3 py-2 text-xs font-bold text-on-primary">
                  <BookOpen size={14} /> Ler esta
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </Modal>
  );
}
