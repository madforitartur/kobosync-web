/**
 * sync-library.ts
 *
 * FASE 1 — syncLibrary() — rápido (<30s):
 *   Lista todos os EPUBs do Drive recursivamente e insere entradas básicas
 *   (título do nome do ficheiro) para os livros novos no Firestore.
 *   Sem download de EPUBs.
 *
 * FASE 2 — processamento de capas — chamado separadamente via
 *   /api/covers/sync-all: para cada livro sem capa, descarrega o EPUB
 *   (parcialmente), extrai a capa, comprime e envia para o Google Drive
 *   (conta das capas). Nada é guardado no Firebase além do link.
 */

import { getServerConfig } from "@/lib/env";
import { listDriveEpubs } from "@/lib/google-drive";
import { allFolderIds } from "@/lib/firebase/drive-folders";
import { mainFolderPatches } from "@/lib/duplicates";
import { parseFolderIds } from "@/lib/google-drive";
import { insertNewBooks, countBooksWithoutCover, getAllBooksCached, patchBooks } from "@/lib/firebase/books";

const stripExtension = (name: string) => name.replace(/\.(epub|pdf)$/i, "");

function basicMetadataFromFilename(fileName: string) {
  const name = stripExtension(fileName);
  const separator = name.lastIndexOf(" - ");
  if (separator > 0) {
    return {
      title: name.slice(0, separator).trim(),
      author: name.slice(separator + 3).trim() || null,
    };
  }
  return { title: name, author: null };
}

function pdfMetadataFromFilename(fileName: string) {
  return basicMetadataFromFilename(fileName.replace(/_/g, " ").replace(/\s{2,}/g, " "));
}

/** Regista (ou corrige) a pasta de origem de cada livro, a partir da listagem do Drive. Devolve quantos mudaram. */
export async function applyDriveRoots(files: { id: string; root?: string }[]): Promise<number> {
  const rootOf = new Map(files.filter((f) => f.root).map((f) => [f.id, f.root as string]));
  const changed = (await getAllBooksCached(true)).filter((b) => b.drive_file_id && rootOf.has(b.drive_file_id) && b.drive_root !== rootOf.get(b.drive_file_id));
  if (changed.length) await patchBooks(changed.map((b) => ({ id: b.id, drive_root: rootOf.get(b.drive_file_id as string) as string })));
  return changed.length;
}

/** Lê o Drive e atualiza a pasta de origem dos livros (usado antes de aplicar a regra da Pasta principal). */
export async function refreshDriveRoots(): Promise<number> {
  const config = getServerConfig();
  const { files } = await listDriveEpubs({
    clientEmail: config.googleClientEmail,
    privateKey: config.googlePrivateKey,
    sharedDriveId: config.googleSharedDriveId,
    folderId: (await allFolderIds(config.googleDriveFolderId)).join(","),
  });
  return applyDriveRoots(files);
}

export async function syncLibrary() {
  const config = getServerConfig();

  // ── 1. Listar todos os EPUBs do Drive (recursivo) ──
  const { files, warnings } = await listDriveEpubs({
    clientEmail: config.googleClientEmail,
    privateKey: config.googlePrivateKey,
    sharedDriveId: config.googleSharedDriveId,
    folderId: (await allFolderIds(config.googleDriveFolderId)).join(","),
  });

  // ── 2. Inserir apenas livros novos no Firestore ──
  const newCount = await insertNewBooks(files, basicMetadataFromFilename);

  await applyDriveRoots(files);

  // Repetidos novos: a cópia da pasta principal é a que fica visível (só em grupos ainda por decidir).
  try {
    const mainRoots = new Set(parseFolderIds(config.googleDriveFolderId));
    const patches = mainFolderPatches(await getAllBooksCached(true), mainRoots, true);
    if (patches.length) await patchBooks(patches);
  } catch (e) {
    warnings.push(`Repetidos: ${e instanceof Error ? e.message : "erro"}.`);
  }

  // ── 2b. PDFs das mesmas pastas (biblioteca de PDFs, à parte) ──
  let newPdfs = 0;
  let pdfFound = 0;
  const pdfWarnings: string[] = [];
  try {
    const pdf = await listDriveEpubs({
      clientEmail: config.googleClientEmail,
      privateKey: config.googlePrivateKey,
      sharedDriveId: config.googleSharedDriveId,
      folderId: (await allFolderIds(config.googleDriveFolderId)).join(","),
    }, "pdf");
    pdfFound = pdf.files.length;
    newPdfs = await insertNewBooks(pdf.files, pdfMetadataFromFilename, "pdf");
  } catch (e) {
    pdfWarnings.push(`PDFs: ${e instanceof Error ? e.message : "erro"}.`);
  }

  // ── 3. Contar livros sem capa (para informar o utilizador) ──
  const withoutCover = await countBooksWithoutCover();

  const warn = [...warnings, ...pdfWarnings].length ? ` Atenção: ${[...warnings, ...pdfWarnings].join(" ")}` : "";
  const pdfNote = newPdfs > 0 ? ` ${newPdfs} PDF${newPdfs !== 1 ? "s" : ""} novo${newPdfs !== 1 ? "s" : ""}.` : "";
  return {
    found: files.length,
    newBooks: newCount,
    newPdfs,
    pdfFound,
    withoutCover,
    warnings,
    message:
      (newCount > 0
        ? `${newCount} livro${newCount !== 1 ? "s" : ""} novo${newCount !== 1 ? "s" : ""} adicionado${newCount !== 1 ? "s" : ""}.${withoutCover ? ` ${withoutCover} sem capa — clica em "Capas" para processar.` : ""}`
        : withoutCover
          ? `Sem livros novos. ${withoutCover} sem capa — clica em "Capas" para processar.`
          : "Biblioteca actualizada.") + pdfNote + warn,
  };
}
