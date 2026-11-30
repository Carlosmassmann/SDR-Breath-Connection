import { createHmac, timingSafeEqual } from "crypto";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";

export const SESSION_COOKIE = "bc_painel";

function password() {
  const p = process.env.PANEL_PASSWORD;
  if (!p || p.length < 8) throw new Error("Defina PANEL_PASSWORD (mínimo 8 caracteres) nas variáveis de ambiente.");
  return p;
}

/** Token da sessão: muda automaticamente quando a senha muda (derruba todo mundo). */
export function sessionToken() {
  return createHmac("sha256", password()).update("breath-painel-v1").digest("hex");
}

export function checkPassword(input: string) {
  const a = Buffer.from(createHmac("sha256", "cmp").update(input).digest("hex"));
  const b = Buffer.from(createHmac("sha256", "cmp").update(password()).digest("hex"));
  return timingSafeEqual(a, b);
}

export async function isAuthed() {
  const c = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!c) return false;
  const a = Buffer.from(c);
  const b = Buffer.from(sessionToken());
  return a.length === b.length && timingSafeEqual(a, b);
}

/** Use no topo de toda página e server action do painel. */
export async function requireAuth() {
  if (!(await isAuthed())) redirect("/login");
}
