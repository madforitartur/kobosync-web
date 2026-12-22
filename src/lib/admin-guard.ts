import { NextResponse } from "next/server";
import { ADMIN_ID } from "@/lib/auth";
import { currentUserId } from "@/lib/session";
import { getUser } from "@/lib/firebase/users";

/** Devolve uma resposta 403 se o utilizador atual não for o administrador. */
export async function requireAdmin(): Promise<NextResponse | null> {
  return (await currentUserId()) === ADMIN_ID ? null : NextResponse.json({ error: "Só o administrador pode fazer isto." }, { status: 403 });
}

/** O administrador, ou um utilizador a quem o administrador deu permissão para gerir os livros. */
export async function requireBookManager(): Promise<NextResponse | null> {
  const uid = await currentUserId();
  if (uid === ADMIN_ID) return null;
  const user = await getUser(uid).catch(() => null);
  return user?.canManageBooks ? null : NextResponse.json({ error: "Não tens permissão para gerir os livros." }, { status: 403 });
}
