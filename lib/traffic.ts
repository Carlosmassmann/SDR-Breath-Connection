import { db, Conversation } from "./db";
import { listOfferings, Offering, visibleOfferings } from "./catalog";

/**
 * Campanhas de tráfego pago. Cada anúncio tem uma mensagem pronta; o lead é marcado com
 * `source` e, se a oferta da campanha estiver ATIVA na agenda (não rascunho/encerrada),
 * recebe as boas-vindas (texto + PDF) e a IA atende. Com a oferta em rascunho, o lead
 * só entra no CRM, sem nenhuma resposta.
 */
export type Campaign = {
  source: string;
  label: string;
  /** Valor de conversations.interest */
  interest: string;
  /** Tipo de oferta usado para focar a base de conhecimento da IA */
  kind: string;
  /** Qual oferta da agenda é a desta campanha */
  matches: (o: Offering) => boolean;
  /** Mensagens prontas do anúncio (normalizadas: sem acento/pontuação, minúsculas) */
  phrases: string[];
  /** Primeiro contato que cita claramente o produto */
  mention: RegExp;
};

export const RETIRO_AD_SOURCE = "trafego_retiro";
export const BUTEYKO_AD_SOURCE = "trafego_buteyko";

export const CAMPAIGNS: Campaign[] = [
  {
    source: BUTEYKO_AD_SOURCE,
    label: "Tráfego · Buteyko",
    interest: "formacao",
    kind: "formacao",
    matches: (o) => /buteyko/i.test(o.title),
    phrases: [
      "saber mais sobre a formacao do metodo buteyko", // "Olá, gostaria de saber mais sobre a formação do Método Buteyko."
      "formacao do metodo buteyko",
    ],
    mention: /\bbuteyko\b/,
  },
  {
    source: RETIRO_AD_SOURCE,
    label: "Tráfego · Retiro",
    interest: "retiro",
    kind: "retiro",
    matches: (o) => o.kind === "retiro",
    phrases: [
      "gostaria de mais informacoes sobre o retiro", // "Olá! Gostaria de mais informações sobre o Retiro!"
      "posso ter mais informacoes sobre isso", // "Olá! Posso ter mais informações sobre isso?" (padrão do Meta)
    ],
    mention: /\b(retiro|reveillon)\b/,
  },
];

export const SOURCES: Record<string, string> = Object.fromEntries(CAMPAIGNS.map((c) => [c.source, c.label]));

const norm = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9 ]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();

/**
 * Campanha da mensagem: frase do anúncio a qualquer momento, ou (só no primeiro contato)
 * menção clara ao produto. Tolera acento, pontuação, maiúsculas e variações no começo.
 */
export function detectCampaign(text: string | undefined | null, firstContact: boolean): Campaign | null {
  if (!text) return null;
  const t = norm(text);
  return (
    CAMPAIGNS.find((c) => c.phrases.some((p) => t.includes(p))) ??
    (firstContact ? CAMPAIGNS.find((c) => c.mention.test(t)) ?? null : null)
  );
}

export function campaignBySource(source: string | null | undefined) {
  return CAMPAIGNS.find((c) => c.source === source) ?? null;
}

/**
 * Oferta ativa da campanha. `preview` (números de teste) enxerga também a oferta em
 * rascunho, para testar antes de liberar para os leads.
 */
export async function campaignOffering(c: Campaign, preview = false): Promise<Offering | null> {
  const all = await listOfferings().catch(() => [] as Offering[]);
  return visibleOfferings(all, preview).find(c.matches) ?? null;
}

/** Marca o lead como vindo da campanha, sem sobrescrever o que já foi preenchido. */
export async function tagAdLead(conv: Conversation, c: Campaign) {
  const patch: Record<string, string> = { source: c.source };
  if (!conv.interest) patch.interest = c.interest;
  if (!conv.interested_in) {
    const o = (await listOfferings().catch(() => [] as Offering[])).find(c.matches);
    if (o) patch.interested_in = o.title;
  }
  const { error } = await db().from("conversations").update(patch).eq("id", conv.id);
  if (error) console.error("tagAdLead", error.message);
}
