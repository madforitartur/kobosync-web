"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { BookMarked, Headphones, X } from "lucide-react";
import { AUDIO_EVENT, dismissStory, getAudioProgress, storiesInProgress, type AudioInProgress } from "@/lib/audio-progress";
import { BookCover } from "@/components/BookCover";
import { cleanBookTitle } from "@/lib/book-title";
import type { ReadingEntry } from "@/lib/reading-progress";
import type { Book } from "@/types/library";

type ReadingListProps = {
  entries: ReadingEntry[];
  onOpen: (bookId: string) => void;
  onRemove: (bookId: string) => void;
};

function timeAgo(timestamp: number): string {
  const minutes = Math.floor((Date.now() - timestamp) / 60_000);
  if (minutes < 1) return "agora mesmo";
  if (minutes < 60) return `há ${minutes} min`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `há ${hours} h`;
  const days = Math.floor(hours / 24);
  if (days === 1) return "ontem";
  return `há ${days} dias`;
}

function clock(sec: number) {
  const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = Math.floor(sec % 60);
  return `${h ? `${h}:${String(m).padStart(2, "0")}` : m}:${String(s).padStart(2, "0")}`;
}

/** Audiobooks com audição começada: abrem a história e retomam do ponto onde ficaram. */
function AudiobooksInProgress({ items }: { items: AudioInProgress[] }) {
  return (
    <section aria-label="Audiobooks em curso" className="mb-6">
      <h2 className="mb-3 flex items-center gap-2 text-sm font-bold uppercase tracking-wide text-on-surface-variant"><Headphones size={16} /> Audiobooks em curso</h2>
      <ul className="space-y-3">
        {items.map((a) => {
          const pct = a.dur > 0 ? Math.min(100, Math.max(1, Math.round((a.pos / a.dur) * 100))) : 0;
          return (
            <li key={a.story} className="flex gap-2 rounded-2xl border border-outline-variant bg-surface-container-lowest p-3">
              <Link href={`/audiobooks#${encodeURIComponent(a.story)}`} aria-label={`Continuar a ouvir ${a.storyTitle}`} className="flex min-w-0 flex-1 gap-3">
                {a.image ? <img src={a.image} alt="" loading="lazy" className="h-16 w-16 shrink-0 rounded-lg object-cover" /> : <span className="flex h-16 w-16 shrink-0 items-center justify-center rounded-lg bg-surface-container text-primary"><Headphones size={26} /></span>}
                <span className="min-w-0 flex-1 py-0.5">
                  <span className="line-clamp-2 block font-bold leading-snug text-primary">{a.storyTitle}</span>
                  <span className="mt-0.5 block truncate text-xs text-on-surface-variant">Episódio {a.n} · {a.episodeTitle}</span>
                  {pct > 0 && (
                    <span role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} className="mt-3 block h-1.5 w-full overflow-hidden rounded-full bg-surface-container-high">
                      <span className="block h-full rounded-full bg-primary" style={{ width: `${pct}%` }} />
                    </span>
                  )}
                  <span className="mt-1.5 block text-[11px] text-outline">Ouvido até {clock(a.pos)}{a.dur ? ` de ${clock(a.dur)}` : ""} · {timeAgo(a.ts)}</span>
                </span>
              </Link>
              <button onClick={() => dismissStory(a.story)} aria-label={`Tirar ${a.storyTitle} da lista de leitura`} className="flex h-8 w-8 shrink-0 items-center justify-center self-start rounded-full text-outline transition hover:bg-surface-container"><X size={16} /></button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

export function ReadingList({ entries, onOpen, onRemove }: ReadingListProps) {
  const [audios, setAudios] = useState<AudioInProgress[]>([]);
  useEffect(() => {
    const read = () => setAudios(storiesInProgress(getAudioProgress()));
    read();
    window.addEventListener(AUDIO_EVENT, read);
    window.addEventListener("kobosync:remote-applied", read);
    return () => { window.removeEventListener(AUDIO_EVENT, read); window.removeEventListener("kobosync:remote-applied", read); };
  }, []);

  // Dados guardados no dispositivo aparecem logo; em segundo plano vamos buscar
  // os dados actuais (ex.: capas que só foram sincronizadas depois de começar a ler).
  const [fresh, setFresh] = useState<Record<string, Book>>({});
  const idsKey = useMemo(() => entries.map((e) => e.id).join(","), [entries]);

  useEffect(() => {
    if (!idsKey) return;
    const controller = new AbortController();
    (async () => {
      try {
        const res = await fetch("/api/books/selected", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ ids: idsKey.split(",") }),
          signal: controller.signal,
        });
        if (!res.ok) return;
        const data = await res.json();
        const map: Record<string, Book> = {};
        for (const book of (data.books ?? []) as Book[]) map[book.id] = book;
        setFresh(map);
      } catch {
        // offline: continua a usar os dados guardados
      }
    })();
    return () => controller.abort();
  }, [idsKey]);

  if (entries.length === 0 && audios.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center py-20 text-center">
        <BookMarked className="mb-4 text-outline" size={44} strokeWidth={1.4} />
        <p className="font-bold text-on-surface-variant">Ainda não estás a ler nada</p>
        <p className="mt-2 max-w-xs text-sm text-outline">
          Abre um livro com “Ler agora” e ele aparece aqui, pronto para continuares de onde paraste.
        </p>
      </div>
    );
  }

  return (
    <>
    {audios.length > 0 && <AudiobooksInProgress items={audios} />}
    {entries.length > 0 && audios.length > 0 && <h2 className="mb-3 flex items-center gap-2 text-sm font-bold uppercase tracking-wide text-on-surface-variant"><BookMarked size={16} /> Livros</h2>}
    <ul className="space-y-3">
      {entries.map((entry) => {
        const book = fresh[entry.id];
        const title = cleanBookTitle(book?.title ?? entry.title);
        const author = book?.author ?? entry.author;
        const cover = book?.cover_url ?? entry.cover_url;
        const pct = Math.max(1, Math.round(entry.ratio * 100));

        return (
          <li
            key={entry.id}
            className="flex gap-2 rounded-2xl border border-outline-variant bg-surface-container-lowest p-3"
          >
            <button
              onClick={() => onOpen(entry.id)}
              className="flex min-w-0 flex-1 gap-3 text-left"
              aria-label={`Continuar a ler ${title}`}
            >
              <div className="w-16 shrink-0">
                <BookCover coverUrl={cover} title={title} author={author} />
              </div>
              <div className="min-w-0 flex-1 py-0.5">
                <p className="line-clamp-2 font-bold leading-snug text-primary">{title}</p>
                <p className="mt-0.5 truncate text-xs text-on-surface-variant">
                  {author ?? "Autor desconhecido"}
                </p>
                <div
                  className="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-surface-container-high"
                  role="progressbar"
                  aria-valuenow={pct}
                  aria-valuemin={0}
                  aria-valuemax={100}
                >
                  <div className="h-full rounded-full bg-primary" style={{ width: `${pct}%` }} />
                </div>
                <p className="mt-1.5 text-[11px] text-outline">
                  {pct}% lido · {timeAgo(entry.updatedAt)}
                </p>
              </div>
            </button>
            <button
              onClick={() => onRemove(entry.id)}
              aria-label={`Tirar ${title} da lista de leitura`}
              className="flex h-8 w-8 shrink-0 items-center justify-center self-start rounded-full text-outline transition hover:bg-surface-container"
            >
              <X size={16} />
            </button>
          </li>
        );
      })}
    </ul>
    </>
  );
}
