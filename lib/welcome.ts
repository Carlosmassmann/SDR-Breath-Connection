import { Conversation, insertMessage } from "./db";
import { env } from "./env";
import { listOfferings, Offering } from "./catalog";
import { sendDocument, sendText } from "./zapi";

/**
 * Modelo padrão das boas-vindas do anúncio. Cada bloco separado por linha em branco
 * vira uma mensagem no WhatsApp. Variáveis: {saudacao} {nome} {atendente} {vagas}
 * {vagas_restantes} {vagas_preenchidas} {total_vagas} {evento}
 */
export const DEFAULT_WELCOME = `{saudacao}{nome}! 🌿

Tudo bem? Aqui é a {atendente}, da Breath Connection.
Vou te encaminhar as informações sobre o retiro e qualquer dúvida estou aqui 🫁
{vagas}`;

export const WELCOME_VARS = "{saudacao} {nome} {atendente} {vagas} {vagas_restantes} {vagas_preenchidas} {total_vagas} {evento}";

function greeting() {
  const h = Number(
    new Date().toLocaleString("en-US", { timeZone: "America/Sao_Paulo", hour: "2-digit", hour12: false }),
  ) % 24;
  return h >= 5 && h < 12 ? "Bom dia" : h >= 12 && h < 18 ? "Boa tarde" : "Boa noite";
}

/** Primeiro nome "apresentável" do WhatsApp, ou vazio se não parecer um nome. */
export function firstName(raw: string | null | undefined) {
  const w = (raw ?? "").trim().split(/\s+/)[0] ?? "";
  if (!/^[\p{L}][\p{L}'-]{1,24}$/u.test(w)) return "";
  return w.charAt(0).toLocaleUpperCase("pt-BR") + w.slice(1).toLocaleLowerCase("pt-BR");
}

export function renderWelcome(o: Offering, name: string): string[] {
  const total = o.total_spots ?? null;
  const left = o.spots_left ?? null;
  const filled = total != null && left != null ? total - left : null;
  let vagas = "";
  if (o.status === "esgotado" || left === 0) vagas = "As vagas estão esgotadas no momento, mas posso te colocar na lista de espera.";
  else if (total != null && left != null && filled != null && filled > 0)
    vagas = `Estamos com ${filled} das ${total} vagas preenchidas, restam ${left} no momento.`;
  else if (left != null) vagas = `Restam ${left} vagas no momento.`;

  const vars: Record<string, string> = {
    saudacao: greeting(),
    nome: name ? `, ${name}` : "",
    atendente: env.agentName,
    vagas,
    vagas_restantes: left != null ? String(left) : "",
    vagas_preenchidas: filled != null ? String(filled) : "",
    total_vagas: total != null ? String(total) : "",
    evento: o.title,
  };
  const tpl = o.welcome_message?.trim() || DEFAULT_WELCOME;
  const text = tpl.replace(/\{(\w+)\}/g, (m, k) => (k in vars ? vars[k] : m));
  return text
    .split(/\n\s*\n/)
    .map((b) => b.split("\n").map((l) => l.trimEnd()).filter((l) => l.trim()).join("\n").trim())
    .filter(Boolean);
}

/** O Retiro em destaque na agenda (o primeiro aberto/em breve/esgotado do tipo retiro). */
export async function currentRetiro() {
  const all = await listOfferings().catch(() => [] as Offering[]);
  return all.find((o) => o.kind === "retiro" && ["aberto", "em_breve", "esgotado"].includes(o.status)) ?? null;
}

/** Envia as boas-vindas do anúncio (texto + PDF) e registra no histórico. Retorna false se não há retiro. */
export async function sendRetiroWelcome(conv: Conversation, phone: string, senderName?: string | null) {
  const o = await currentRetiro();
  if (!o) return false;
  const parts = renderWelcome(o, firstName(senderName ?? conv.name));
  for (const part of parts) {
    const delay = Math.min(6, Math.max(2, Math.round(part.length / 40)));
    const id = await sendText(phone, part, delay);
    await insertMessage(conv.id, "assistant", part, id);
  }
  if (o.welcome_pdf_url) {
    const fileName = o.welcome_pdf_name || `${o.title}.pdf`;
    try {
      const id = await sendDocument(phone, o.welcome_pdf_url, fileName);
      await insertMessage(conv.id, "assistant", `[PDF enviado: ${fileName}, com todas as informações de ${o.title}]`, id);
    } catch (e) {
      console.error("welcome pdf", e);
    }
  }
  return true;
}
