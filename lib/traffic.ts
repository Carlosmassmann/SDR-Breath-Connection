import { db, Conversation } from "./db";
import { listOfferings } from "./catalog";

/** Origem gravada em conversations.source para quem veio do anúncio do Retiro. */
export const RETIRO_AD_SOURCE = "trafego_retiro";

export const SOURCES: Record<string, string> = {
  [RETIRO_AD_SOURCE]: "Tráfego · Retiro",
};

const norm = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9 ]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();

/**
 * Mensagem pronta do anúncio: "Olá! Gostaria de mais informações sobre o Retiro!".
 * Tolera acento, pontuação e maiúsculas, e pequenas variações no começo.
 */
export function isRetiroAdMessage(text: string | undefined | null) {
  if (!text) return false;
  return norm(text).includes("gostaria de mais informacoes sobre o retiro");
}

/** Primeiro contato que fala claramente do Retiro (ex.: "Informações sobre o retiro de Réveillon"). */
export function mentionsRetiro(text: string | undefined | null) {
  if (!text) return false;
  const t = norm(text);
  return /\bretiro\b/.test(t) || /\breveillon\b/.test(t);
}

/** Marca o lead como vindo do tráfego do Retiro, sem sobrescrever o que já foi preenchido. */
export async function tagRetiroAdLead(conv: Conversation) {
  const patch: Record<string, string> = { source: RETIRO_AD_SOURCE };
  if (!conv.interest) patch.interest = "retiro";
  if (!conv.interested_in) {
    const retiro = (await listOfferings().catch(() => [])).find(
      (o) => o.kind === "retiro" && o.status !== "encerrado" && o.status !== "rascunho",
    );
    if (retiro) patch.interested_in = retiro.title;
  }
  const { error } = await db().from("conversations").update(patch).eq("id", conv.id);
  if (error) console.error("tagRetiroAdLead", error.message);
}
