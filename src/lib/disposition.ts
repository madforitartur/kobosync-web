/**
 * Content-Disposition para descargas. No iPhone/iPad as descargas com "attachment" abrem em branco na vista de
 * Safari dentro da app (não suporta descargas); com "inline" o iOS mostra a pré-visualização do ficheiro, com
 * "Abrir em Livros" / Partilhar / Guardar em Ficheiros, e o nome do ficheiro mantém-se.
 */
export function isIOS(request: Request): boolean {
  return /iPhone|iPad|iPod/i.test(request.headers.get("user-agent") ?? "");
}

export function contentDisposition(request: Request, filename: string): string {
  const kind = isIOS(request) ? "inline" : "attachment";
  const ascii = filename.replace(/[^\x20-\x7e]/g, "_").replace(/["\\]/g, "_");
  return `${kind}; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(filename)}`;
}
