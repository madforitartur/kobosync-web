const DRIVE_API = "https://www.googleapis.com/drive/v3";
const TOKEN_URL = "https://oauth2.googleapis.com/token";

/** Confirma que a conta de serviço vê esta pasta e devolve o nome; lança um erro legível se não. */
export async function getDriveFolderInfo(clientEmail: string, privateKey: string, id: string): Promise<{ id: string; name: string }> {
  const token = await getAccessToken(clientEmail, privateKey);
  const r = await fetch(`${DRIVE_API}/files/${encodeURIComponent(id)}?fields=id,name,mimeType&supportsAllDrives=true`, { headers: { Authorization: `Bearer ${token}` } });
  if (r.status === 404 || r.status === 403) throw new Error(`Sem acesso a esta pasta. Partilha-a (como Leitor) com ${clientEmail} e tenta de novo.`);
  if (!r.ok) throw new Error(`O Drive respondeu com erro ${r.status}.`);
  const d = (await r.json()) as { id: string; name: string; mimeType: string };
  if (d.mimeType !== "application/vnd.google-apps.folder") throw new Error("Esse link não é de uma pasta.");
  return { id: d.id, name: d.name };
}

export interface DriveFile {
  id:            string;
  name:          string;
  size?:         string;
  modifiedTime?: string;
  mimeType?:     string;
  thumbnailLink?: string;
  /** Pasta raiz configurada de onde o ficheiro veio. */
  root?:         string;
}

/**
 * Aceita um ou vários IDs/links de pastas (separados por vírgula, espaço ou nova linha),
 * por exemplo "1AbC…, https://drive.google.com/drive/folders/1XyZ…?usp=sharing".
 */
export function parseFolderIds(raw?: string | null): string[] {
  if (!raw) return [];
  const ids = raw
    .split(/[\s,;]+/)
    .map((t) => t.match(/\/folders\/([\w-]+)/)?.[1] ?? t.trim())
    .filter((t) => /^[\w-]{10,}$/.test(t));
  return [...new Set(ids)];
}

interface ListDriveEpubsParams {
  clientEmail:    string;
  privateKey:     string;
  sharedDriveId?: string;
  folderId?:      string;
}

const tokenCache = new Map<string, { token: string; exp: number }>();

/** Token OAuth com cache (~1h): evita pedir um token novo por cada EPUB descarregado. */
async function getAccessToken(
  clientEmail: string,
  privateKey: string,
  scope: string = "https://www.googleapis.com/auth/drive.readonly",
): Promise<string> {
  const key = `${clientEmail}|${scope}`;
  const hit = tokenCache.get(key);
  if (hit && hit.exp > Date.now() + 60_000) return hit.token;
  const token = await requestAccessToken(clientEmail, privateKey, scope);
  tokenCache.set(key, { token, exp: Date.now() + 55 * 60_000 });
  return token;
}

async function requestAccessToken(
  clientEmail: string,
  privateKey: string,
  scope: string = "https://www.googleapis.com/auth/drive.readonly",
): Promise<string> {
  const now     = Math.floor(Date.now() / 1000);
  const header  = Buffer.from(JSON.stringify({ alg: "RS256", typ: "JWT" })).toString("base64url");
  const payload = Buffer.from(JSON.stringify({
    iss: clientEmail, scope,
    aud: TOKEN_URL,   iat: now, exp: now + 3600,
  })).toString("base64url");
  const unsigned = `${header}.${payload}`;
  const pem = privateKey
    .replace(/-----BEGIN PRIVATE KEY-----/, "")
    .replace(/-----END PRIVATE KEY-----/, "")
    .replace(/\s/g, "");
  const ck = await crypto.subtle.importKey(
    "pkcs8", Buffer.from(pem, "base64"),
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["sign"],
  );
  const sig = Buffer.from(
    await crypto.subtle.sign("RSASSA-PKCS1-v1_5", ck, new TextEncoder().encode(unsigned))
  ).toString("base64url");
  const jwt = `${unsigned}.${sig}`;
  const res  = await fetch(TOKEN_URL, {
    method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: `grant_type=urn%3Aietf%3Aparams%3Aoauth%3Agrant-type%3Ajwt-bearer&assertion=${jwt}`,
  });
  const data = await res.json();
  if (!data.access_token) throw new Error(`Drive auth failed: ${JSON.stringify(data)}`);
  return data.access_token;
}

// Parâmetros comuns para todas as chamadas à API do Drive
function driveParams(sharedDriveId?: string): Record<string, string> {
  return sharedDriveId
    ? { driveId: sharedDriveId, corpora: "drive", includeItemsFromAllDrives: "true", supportsAllDrives: "true" }
    : { includeItemsFromAllDrives: "true", supportsAllDrives: "true" };
}

/**
 * Lista todos os items (ficheiros ou pastas) dentro de uma pasta, com paginação.
 */
async function listChildren(
  token:         string,
  parentId:      string,
  mimeFilter:    string,  // e.g. "mimeType='application/vnd.google-apps.folder'" ou "mimeType!='...'"
  sharedDriveId?: string,
): Promise<DriveFile[]> {
  const all: DriveFile[] = [];
  let   pageToken: string | undefined;

  do {
    const params = new URLSearchParams({
      q:        `'${parentId}' in parents and ${mimeFilter} and trashed=false`,
      fields:   "nextPageToken,files(id,name,size,modifiedTime,mimeType,thumbnailLink)",
      pageSize: "1000",
      ...driveParams(sharedDriveId),
      ...(pageToken ? { pageToken } : {}),
    });

    const res  = await fetch(`${DRIVE_API}/files?${params}`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    const data = await res.json();
    if (data.error) throw new Error(`Drive API error: ${JSON.stringify(data.error)}`);
    all.push(...(data.files ?? []));
    pageToken = data.nextPageToken;
  } while (pageToken);

  return all;
}

/**
 * Lista todos os EPUBs de forma recursiva a partir de uma pasta raiz.
 *
 * Algoritmo BFS:
 * 1. Começa na pasta raiz (folderId)
 * 2. Lista todas as subpastas directas → adiciona à fila
 * 3. Lista todos os ficheiros EPUBs directos → adiciona ao resultado
 * 4. Repete para cada subpasta da fila
 *
 * Desta forma apanha EPUBs em qualquer nível de profundidade (A/autor/livro.epub, etc.)
 */
export async function listDriveEpubs(
  params: ListDriveEpubsParams,
  ext: "epub" | "pdf" = "epub",
): Promise<{ files: DriveFile[]; token: string; warnings: string[] }> {
  const { clientEmail, privateKey, sharedDriveId } = params;
  const mime = ext === "pdf" ? "application/pdf" : "application/epub+zip";
  const folderIds = parseFolderIds(params.folderId);
  const folderId = folderIds.length > 0;
  const warnings: string[] = [];
  const token = await getAccessToken(clientEmail, privateKey);

  const allFiles = new Map<string, DriveFile>(); // dedup por id
  const FOLDER_MIME = "application/vnd.google-apps.folder";

  // Fila BFS de pastas a explorar
  const rootOf = new Map<string, string>(); // pasta → pasta raiz
  const roots: string[] = [];
  // Confirma que cada pasta raiz é visível para a conta de serviço (senão a lista vinha vazia sem avisar)
  for (const id of folderIds) {
    try {
      const r = await fetch(`${DRIVE_API}/files/${id}?fields=id,name,mimeType&supportsAllDrives=true`, { headers: { Authorization: `Bearer ${token}` } });
      if (r.ok) roots.push(id);
      else warnings.push(`Pasta ${id}: sem acesso (${r.status}) — partilha-a com ${clientEmail}.`);
    } catch {
      warnings.push(`Pasta ${id}: não foi possível contactar o Drive.`);
    }
  }
  const queue: string[] = [];

  // Se não tiver folderId configurado, pesquisa global na drive
  if (!folderId) {
    const params2 = new URLSearchParams({
      q:        `name contains '.${ext}' and trashed=false`,
      fields:   "nextPageToken,files(id,name,size,modifiedTime,mimeType)",
      pageSize: "1000",
      ...driveParams(sharedDriveId),
    });
    let pt: string | undefined;
    do {
      const res  = await fetch(`${DRIVE_API}/files?${params2}`, { headers: { Authorization: `Bearer ${token}` } });
      const data = await res.json();
      for (const f of (data.files ?? []) as DriveFile[]) {
        if (f.name.toLowerCase().endsWith(`.${ext}`)) allFiles.set(f.id, f);
      }
      pt = data.nextPageToken;
      if (pt) params2.set("pageToken", pt);
    } while (pt);

    const files = Array.from(allFiles.values());
    console.log(`[Drive] Global search: ${files.length} EPUBs`);
    return { files, token, warnings };
  }

  // BFS recursivo — 1 query por pasta (traz TUDO: subpastas + ficheiros).
  // Uma pasta raiz de cada vez, pela ordem recebida (a principal primeiro): um ficheiro ou subpasta que
  // esteja dentro de duas raízes fica sempre atribuído à primeira, em vez de depender de quem chega antes.
  const visited = new Set<string>();
  let depth = 0;
  for (const root of roots) {
    if (visited.has(root)) continue; // esta raiz está dentro de uma anterior: os seus livros já pertencem a essa
    visited.add(root);
    rootOf.set(root, root);
    queue.length = 0;
    queue.push(root);
    let level = 0;
    while (queue.length > 0 && level < 10) {
      const batch = [...queue];
      queue.length = 0;
      level++;
      depth = Math.max(depth, level);

      // Processa até 20 pastas em paralelo
      for (let i = 0; i < batch.length; i += 20) {
        const chunk = batch.slice(i, i + 20);
        await Promise.all(chunk.map(async (parentId) => {
          try {
            // Uma única query por pasta: traz subpastas E ficheiros EPUB
            const all = await listChildren(
              token, parentId,
              `(mimeType='${FOLDER_MIME}' or mimeType='${mime}' or name contains '.${ext}')`,
              sharedDriveId,
            );
            for (const item of all) {
              if (item.mimeType === FOLDER_MIME) {
                if (visited.has(item.id)) continue;
                visited.add(item.id);
                queue.push(item.id);
                rootOf.set(item.id, rootOf.get(parentId) ?? parentId);
              } else if (item.name.toLowerCase().endsWith(`.${ext}`) && !allFiles.has(item.id)) {
                allFiles.set(item.id, { ...item, root: rootOf.get(parentId) ?? parentId });
              }
            }
          } catch (err) {
            console.error(`[Drive] Error listing folder ${parentId}:`, err);
          }
        }));
      }
      console.log(`[Drive] Raiz ${root} nível ${level}: ${batch.length} pastas → ${allFiles.size} ficheiros`);
    }
  }

  const files = Array.from(allFiles.values());
  console.log(`[Drive] Total: ${files.length} EPUBs in ${depth} levels`);
  return { files, token, warnings };
}

/** Download completo de um ficheiro do Drive. */
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const isRetryable = (status: number) => status === 429 || status === 403 || status >= 500;

/**
 * Descarrega um ficheiro do Drive. Tenta de novo (com espera crescente) quando o
 * Drive responde com limite de pedidos (429/403) ou erro temporário (5xx).
 */
export async function downloadFromDrive(fileId: string, token: string): Promise<ArrayBuffer> {
  const MAX_ATTEMPTS = 3;
  let lastError: unknown;

  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    let res: Response;
    try {
      res = await fetch(`${DRIVE_API}/files/${fileId}?alt=media&supportsAllDrives=true`, {
        headers: { Authorization: `Bearer ${token}` },
      });
    } catch (err) {
      lastError = err; // falha de rede
      await sleep(500 * 2 ** attempt);
      continue;
    }

    if (res.ok) return res.arrayBuffer();

    lastError = new Error(`Drive download failed: ${res.status} ${res.statusText}`);
    if (!isRetryable(res.status)) throw lastError;
    await sleep(500 * 2 ** attempt);
  }

  throw lastError instanceof Error ? lastError : new Error("Drive download failed");
}

/** Download parcial (primeiros `bytes`) via HTTP Range request. */
export async function downloadFromDrivePartial(
  fileId: string, token: string, bytes: number,
): Promise<ArrayBuffer> {
  const res = await fetch(
    `${DRIVE_API}/files/${fileId}?alt=media&supportsAllDrives=true`,
    { headers: { Authorization: `Bearer ${token}`, Range: `bytes=0-${bytes - 1}` } },
  );
  if (res.status === 206 || res.status === 200) return res.arrayBuffer();
  throw new Error(`Drive partial download failed: ${res.status}`);
}

/** Download autenticado sem precisar de passar o token externamente. */
export async function downloadFromDriveWithConfig(fileId: string): Promise<ArrayBuffer> {
  const { getServerConfig } = await import("@/lib/env");
  const config = getServerConfig();
  const token  = await getAccessToken(config.googleClientEmail, config.googlePrivateKey);
  return downloadFromDrive(fileId, token);
}

/** Download parcial autenticado sem precisar de passar o token externamente. */
export async function downloadPartialWithConfig(fileId: string, bytes: number): Promise<ArrayBuffer> {
  const { getServerConfig } = await import("@/lib/env");
  const config = getServerConfig();
  const token  = await getAccessToken(config.googleClientEmail, config.googlePrivateKey);
  return downloadFromDrivePartial(fileId, token, bytes);
}

/** Abre um ficheiro do Drive como stream (sem o carregar todo para a memória; sem limite de tamanho da resposta). */
export async function openDriveStream(fileId: string): Promise<Response> {
  const { getServerConfig } = await import("@/lib/env");
  const config = getServerConfig();
  const token = await getAccessToken(config.googleClientEmail, config.googlePrivateKey);
  return fetch(`${DRIVE_API}/files/${encodeURIComponent(fileId)}?alt=media&supportsAllDrives=true`, { headers: { Authorization: `Bearer ${token}` } });
}

/** Miniatura (primeira página) que o Drive gera para um ficheiro, em ~240px. */
export async function fetchDriveThumbnail(url: string, size = 320): Promise<Response> {
  const { getServerConfig } = await import("@/lib/env");
  const config = getServerConfig();
  const token = await getAccessToken(config.googleClientEmail, config.googlePrivateKey);
  return fetch(url.replace(/=s\d+$/, `=s${size}`), { headers: { Authorization: `Bearer ${token}` } });
}

/** Ligação da miniatura (1.ª página) que o Drive gera para um ficheiro; null se ainda não existir. */
export async function getDriveThumbnailLink(fileId: string): Promise<string | null> {
  const { getServerConfig } = await import("@/lib/env");
  const config = getServerConfig();
  const token = await getAccessToken(config.googleClientEmail, config.googlePrivateKey);
  const res = await fetch(`${DRIVE_API}/files/${encodeURIComponent(fileId)}?fields=thumbnailLink&supportsAllDrives=true`, { headers: { Authorization: `Bearer ${token}` } });
  if (!res.ok) throw new Error(`Drive ${res.status}`);
  return ((await res.json()) as { thumbnailLink?: string }).thumbnailLink ?? null;
}
