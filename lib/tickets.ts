import { db, Conversation } from "./db";
import { env } from "./env";
import { sendText } from "./zapi";

/**
 * Chamados para o Juliano (operador):
 *  - "duvida": a Sara não soube responder e disse que ia verificar.
 *  - "humano": alguém da equipe escreveu/mandou áudio no chat do lead; a Sara pausou e pergunta se volta.
 * Status: aberto -> aguardando_aprovacao (só dúvida, com rascunho) -> fechado.
 */
export type TicketKind = "duvida" | "humano";
export type TicketStatus = "aberto" | "aguardando_aprovacao" | "fechado";
export type Ticket = {
  id: number;
  conversation_id: string;
  kind: TicketKind;
  status: TicketStatus;
  question: string | null;
  answer: string | null;
  draft: string | null;
  created_at: string;
};

export const waLink = (phone: string) => `https://wa.me/${phone.replace(/\D/g, "")}`;
export const leadLabel = (c: Pick<Conversation, "name" | "phone">) => c.name?.trim() || "Sem nome";

export async function sendToOperator(message: string) {
  if (!env.operatorPhone) {
    console.warn("OPERATOR_PHONE/HANDOFF_PHONE não configurado; chamado não enviado");
    return;
  }
  await sendText(env.operatorPhone, message, 1);
}

async function create(conversationId: string, kind: TicketKind, question: string | null) {
  const { data, error } = await db()
    .from("tickets")
    .insert({ conversation_id: conversationId, kind, question })
    .select("*")
    .single();
  if (error) throw error;
  return data as Ticket;
}

export async function updateTicket(id: number, patch: Partial<Pick<Ticket, "status" | "answer" | "draft">>) {
  await db().from("tickets").update({ ...patch, updated_at: new Date().toISOString() }).eq("id", id);
}

export async function openTickets(): Promise<Ticket[]> {
  const { data, error } = await db().from("tickets").select("*").neq("status", "fechado").order("id");
  if (error) throw error;
  return (data ?? []) as Ticket[];
}

export async function closeOpenTickets(conversationId: string, kind?: TicketKind) {
  let q = db()
    .from("tickets")
    .update({ status: "fechado", updated_at: new Date().toISOString() })
    .eq("conversation_id", conversationId)
    .neq("status", "fechado");
  if (kind) q = q.eq("kind", kind);
  await q;
}

/** A Sara não soube responder: abre o chamado e manda para o Juliano. */
export async function openQuestionTicket(conv: Conversation, question: string, context: string) {
  const t = await create(conv.id, "duvida", question);
  await sendToOperator(
    `❓ *Dúvida de lead* (#${t.id})\n` +
      `Cliente: ${leadLabel(conv)}\n` +
      `Contato: ${waLink(conv.phone)}\n` +
      `Pergunta: ${question}\n` +
      (context ? `Contexto: ${context}\n` : "") +
      `\n👉 Para a Sara responder: mande a resposta aqui (texto ou áudio). Ela te mostra o texto antes de enviar.\n` +
      `👉 Para assumir você: responda o cliente pelo WhatsApp da Breath (a Sara para na hora) ou mande *assumo #${t.id}*.`,
  );
  return t;
}

/** Humano entrou no chat do lead: a Sara já pausou; pergunta ao Juliano se ela volta. */
export async function openTakeoverTicket(conv: Conversation, what: string) {
  const { data: existing } = await db()
    .from("tickets")
    .select("id")
    .eq("conversation_id", conv.id)
    .eq("kind", "humano")
    .neq("status", "fechado")
    .limit(1);
  if (existing?.length) return; // já tem chamado aberto para esse lead
  // Dúvidas pendentes desse lead deixam de fazer sentido: alguém da equipe está atendendo.
  await closeOpenTickets(conv.id, "duvida");
  const t = await create(conv.id, "humano", what);
  await sendToOperator(
    `🙋 *Atendimento humano detectado* (#${t.id})\n` +
      `Cliente: ${leadLabel(conv)}\n` +
      `Contato: ${waLink(conv.phone)}\n` +
      `Alguém mandou ${what} pelo WhatsApp da Breath nesse chat. *Pausei a Sara nesse lead.*\n\n` +
      `Responda:\n` +
      `• *continuar #${t.id}* → a Sara volta a atender\n` +
      `• *assumo #${t.id}* → fica com a equipe`,
  );
}
