import { db } from "./db";

/* ---------- Eventos e formações ---------- */

export const OFFERING_KINDS = {
  evento: "Evento",
  formacao: "Formação",
  curso: "Curso online",
  retiro: "Retiro",
} as const;

export const OFFERING_STATUS = {
  rascunho: "Rascunho (a IA não vê)",
  em_breve: "Em breve",
  aberto: "Inscrições abertas",
  esgotado: "Esgotado",
  encerrado: "Encerrado (a IA não vê)",
} as const;

export const MODALITIES = { presencial: "Presencial", online: "Online", hibrido: "Híbrido" } as const;

export type Offering = {
  id: string;
  kind: keyof typeof OFFERING_KINDS;
  title: string;
  status: keyof typeof OFFERING_STATUS;
  modality: keyof typeof MODALITIES;
  start_date: string | null;
  end_date: string | null;
  schedule: string | null;
  location: string | null;
  city: string | null;
  price: number | null;
  price_notes: string | null;
  total_spots: number | null;
  spots_left: number | null;
  purchase_url: string | null;
  description: string | null;
  ai_notes: string | null;
  welcome_message?: string | null;
  welcome_pdf_url?: string | null;
  welcome_pdf_name?: string | null;
  created_at: string;
  updated_at: string;
};

export async function listOfferings() {
  const { data, error } = await db()
    .from("offerings")
    .select("*")
    .order("start_date", { ascending: true, nullsFirst: false });
  if (error) throw error;
  return (data ?? []) as Offering[];
}

export async function getOffering(id: string) {
  const { data, error } = await db().from("offerings").select("*").eq("id", id).maybeSingle();
  if (error) throw error;
  return data as Offering | null;
}

/* ---------- Acervo ---------- */

export const DOC_CATEGORIES = {
  tom_de_voz: "Tom de voz",
  marca: "Marca / sobre a Breath",
  produto: "Produto",
  evento: "Evento",
  formacao: "Formação",
  transcricao: "Transcrição de vídeo",
  objecoes: "Objeções e respostas",
  faq: "Perguntas frequentes",
  regras: "Regras e políticas",
  outro: "Outro",
} as const;

export type KnowledgeDoc = {
  id: string;
  title: string;
  category: keyof typeof DOC_CATEGORIES;
  offering_id: string | null;
  content: string;
  active: boolean;
  created_at: string;
  updated_at: string;
};

export async function listDocs() {
  const { data, error } = await db()
    .from("knowledge_docs")
    .select("*")
    .order("category")
    .order("title");
  if (error) throw error;
  return (data ?? []) as KnowledgeDoc[];
}

export async function getDoc(id: string) {
  const { data, error } = await db().from("knowledge_docs").select("*").eq("id", id).maybeSingle();
  if (error) throw error;
  return data as KnowledgeDoc | null;
}

/* ---------- Texto que a IA recebe ---------- */

const brl = (v: number) => v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const br = (d: string) => d.split("-").reverse().join("/");

function todayISO() {
  return new Date().toLocaleDateString("sv-SE", { timeZone: "America/Sao_Paulo" });
}

/**
 * Ofertas visíveis para a IA: sem rascunho/encerrado e sem data já passada.
 * `preview` (só números de teste) mostra também as em rascunho.
 */
export function visibleOfferings(all: Offering[], preview = false) {
  const today = todayISO();
  return all.filter((o) => {
    if ((o.status === "rascunho" && !preview) || o.status === "encerrado") return false;
    const last = o.end_date ?? o.start_date;
    return !last || last >= today;
  });
}

export function offeringToText(o: Offering) {
  const lines = [`## ${o.title} (${OFFERING_KINDS[o.kind]})`];
  lines.push(`- Situação: ${OFFERING_STATUS[o.status].replace(/ \(.*\)$/, "")}`);
  lines.push(`- Modalidade: ${MODALITIES[o.modality]}`);
  if (o.start_date) {
    lines.push(`- Data: ${br(o.start_date)}${o.end_date && o.end_date !== o.start_date ? ` a ${br(o.end_date)}` : ""}`);
  } else lines.push("- Data: a definir (não informe data)");
  if (o.schedule) lines.push(`- Horários/programação: ${o.schedule}`);
  if (o.location || o.city) lines.push(`- Local: ${[o.location, o.city].filter(Boolean).join(", ")}`);
  lines.push(
    o.price != null
      ? `- Valor: ${brl(Number(o.price))}`
      : o.price_notes?.trim()
        ? "- Valor: veja as condições abaixo (use exatamente esses valores)"
        : "- Valor: não cadastrado (não informe valor; transfira para humano)",
  );
  if (o.price_notes) lines.push(`- Condições/inclusos: ${o.price_notes}`);
  if (o.status === "esgotado") lines.push("- Vagas: ESGOTADO. Não ofereça inscrição; ofereça lista de espera transferindo para humano.");
  else if (o.spots_left != null) {
    lines.push(`- Vagas restantes: ${o.spots_left}${o.total_spots ? ` de ${o.total_spots}` : ""}`);
  }
  lines.push(o.purchase_url ? `- Formulário de inscrição (envie SÓ quando a pessoa decidir participar): ${o.purchase_url}` : "- Formulário de inscrição: não há; quando a pessoa decidir participar, use send_to_finance");
  if (o.description) lines.push(`- Descrição: ${o.description}`);
  if (o.ai_notes) lines.push(`- Orientações da equipe: ${o.ai_notes}`);
  return lines.join("\n");
}

/** Categorias que valem para qualquer conversa, mesmo com foco em uma oferta. */
const GENERAL_CATEGORIES = new Set(["tom_de_voz", "marca", "faq", "regras", "objecoes"]);

/**
 * Monta a base de conhecimento dinâmica (acervo + ofertas).
 * Com focusKind (ex.: "retiro"), só entram os documentos daquela oferta e os gerais: corta
 * transcrições de outros produtos que só gastariam tokens nessa conversa.
 */
export async function buildKnowledge(focusKind?: string, preview = false): Promise<{ tone: string; knowledge: string; offerings: string }> {
  const [docs, offers] = await Promise.all([listDocs(), listOfferings()]);
  const kindOf = new Map(offers.map((o) => [o.id, o.kind as string]));
  // Documento ligado a uma oferta em rascunho/encerrada some junto com ela.
  const visibleIds = new Set(visibleOfferings(offers, preview).map((o) => o.id));
  const active = docs.filter(
    (d) =>
      d.active &&
      d.content.trim() &&
      (!d.offering_id || visibleIds.has(d.offering_id)) &&
      (!focusKind ||
        (d.offering_id ? kindOf.get(d.offering_id) === focusKind : GENERAL_CATEGORIES.has(d.category))),
  );
  const tone = active
    .filter((d) => d.category === "tom_de_voz")
    .map((d) => `## ${d.title}\n${d.content.trim()}`)
    .join("\n\n");
  const offerTitle = new Map(offers.map((o) => [o.id, o.title]));
  const knowledge = active
    .filter((d) => d.category !== "tom_de_voz")
    .map((d) => {
      const rel = d.offering_id && offerTitle.get(d.offering_id) ? ` — sobre: ${offerTitle.get(d.offering_id)}` : "";
      return `## [${DOC_CATEGORIES[d.category]}] ${d.title}${rel}\n${d.content.trim()}`;
    })
    .join("\n\n");
  const offerings = visibleOfferings(offers, preview).map(offeringToText).join("\n\n");
  return { tone, knowledge, offerings };
}
