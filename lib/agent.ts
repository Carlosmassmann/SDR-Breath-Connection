import Anthropic from "@anthropic-ai/sdk";
import { env } from "./env";
import { systemBlocks } from "./prompt";
import {
  Conversation,
  StoredMessage,
  insertMessage,
  recentMessages,
  setStatus,
  updateConversation,
} from "./db";
import { sendText } from "./zapi";
import { canAutoSend } from "./guard";
import { openQuestionTicket } from "./tickets";

const TOOLS: Anthropic.Tool[] = [
  {
    name: "save_lead_info",
    description:
      "Registra dados do lead no CRM. Chame sempre que descobrir nome, interesse ou mudar o estágio.",
    input_schema: {
      type: "object",
      properties: {
        name: { type: "string", description: "Nome da pessoa" },
        email: { type: "string", description: "E-mail, se a pessoa informar" },
        city: { type: "string", description: "Cidade/UF, se a pessoa informar" },
        interested_in: {
          type: "string",
          description: "Nome exato do evento, formação, retiro ou curso de interesse (como aparece na agenda/base)",
        },
        interest: {
          type: "string",
          enum: ["sono", "ansiedade", "leveza", "ciclo_menstrual", "detox", "comunidade", "retiro", "suporte", "outro"],
        },
        stage: {
          type: "string",
          enum: ["novo", "qualificando", "interessado", "pronto_para_comprar", "aluno", "descartado"],
        },
        notes: { type: "string", description: "Observações úteis (curtas)" },
      },
    },
  },
  {
    name: "transfer_to_human",
    description:
      "Passa a conversa para a equipe humana e pausa a IA nesta conversa. Use quando houver tema de saúde, pedido de humano, irritação, ou problema de acesso/cobrança/reembolso. Para dúvida sem resposta use check_with_team; para fechamento use send_to_finance.",
    input_schema: {
      type: "object",
      properties: {
        reason: { type: "string", description: "Motivo em uma frase" },
        summary: {
          type: "string",
          description: "Resumo para a equipe: quem é, o que quer, o que já foi dito, próximo passo sugerido",
        },
      },
      required: ["reason", "summary"],
    },
  },
  {
    name: "check_with_team",
    description:
      "Avisa a equipe de uma pergunta que o cliente FEZ e você não sabe responder. Não use para avisos ou comentários do cliente (ex.: 'vamos de carro'), nem repita para uma dúvida que você já disse que ia verificar. (Informação fora da base, marcada [PREENCHER]/[CONFIRMAR], ou caso específico). NÃO pausa a conversa: depois, diga ao cliente que vai verificar essa informação e já retorna, e siga ajudando no que souber.",
    input_schema: {
      type: "object",
      properties: {
        question: { type: "string", description: "A pergunta exata do cliente" },
        context: { type: "string", description: "Contexto curto: quem é e em que ponto está a conversa" },
      },
      required: ["question", "context"],
    },
  },
  {
    name: "send_to_finance",
    description:
      "Use quando a pessoa DECIDIU participar/comprar (disse que quer se inscrever, fechar, pagar, garantir a vaga). Encaminha para o setor financeiro e pausa a IA nesta conversa. Depois, envie o formulário de inscrição (se houver na agenda) e avise que o financeiro vai continuar com ela para o pagamento.",
    input_schema: {
      type: "object",
      properties: {
        offering: { type: "string", description: "Evento/formação/retiro que a pessoa quer fechar (nome exato da agenda)" },
        summary: {
          type: "string",
          description: "Resumo para o financeiro: nome, cidade, quantas pessoas, forma de pagamento que comentou, dúvidas pendentes",
        },
      },
      required: ["offering", "summary"],
    },
  },
];

export const client = () => new Anthropic({ apiKey: env.anthropicKey });

/** Converte o histórico em turnos alternados user/assistant (a API exige). */
export function toAnthropicMessages(history: StoredMessage[]): Anthropic.MessageParam[] {
  const out: Anthropic.MessageParam[] = [];
  for (const m of history) {
    const role = m.role === "user" ? "user" : "assistant";
    const last = out[out.length - 1];
    if (last && last.role === role && typeof last.content === "string") {
      last.content += `\n${m.content}`;
    } else {
      out.push({ role, content: m.content });
    }
  }
  while (out.length && out[0].role !== "user") out.shift();
  return out;
}

async function notifyHuman(conv: Conversation, reason: string, summary: string) {
  if (!env.handoffPhone) return;
  const who = conv.name ? `${conv.name} (${conv.phone})` : conv.phone;
  const msg =
    `🔔 *Lead para atendimento humano*\n` +
    `Contato: ${who}\n` +
    `Motivo: ${reason}\n\n` +
    `${summary}\n\n` +
    `A IA está pausada nessa conversa. Responda direto pelo WhatsApp do número da Breath Connection. ` +
    `Para devolver para a IA, envie /ia naquele chat.`;
  await sendText(env.handoffPhone, msg, 1);
}

async function notifyTeam(phone: string, conv: Conversation, title: string, body: string, footer: string) {
  if (!phone) return;
  const who = conv.name ? `${conv.name} (${conv.phone})` : conv.phone;
  await sendText(phone, `${title}\nContato: ${who}\n\n${body}\n\n${footer}`, 1);
}

/** Une pedaços de texto; se um pedaço terminou no meio da frase, continua na mesma linha. */
function joinChunks(chunks: string[]) {
  let out = "";
  for (const raw of chunks) {
    const c = raw.trim();
    if (!c) continue;
    if (!out) out = c;
    else if (/[.!?…:)\]"'\p{Extended_Pictographic}]$/u.test(out)) out += "\n\n" + c;
    else out += " " + c;
  }
  return out.trim();
}

/**
 * Mensagens do lead que ficaram sem resposta há muito tempo (ex.: dias sem WhatsApp conectado)
 * não podem virar parte da pergunta atual: a IA respondia tudo de uma vez, fora de contexto.
 * Mantém no final só as mensagens do lead dos últimos 30 min antes da mais recente.
 */
const TAIL_WINDOW_MS = 30 * 60_000;
function dropStaleTail(history: StoredMessage[]): StoredMessage[] {
  let start = history.length;
  while (start > 0 && history[start - 1].role === "user") start--;
  if (start === history.length) return history;
  const latest = new Date(history[history.length - 1].created_at).getTime();
  const tail = history.slice(start).filter((m) => latest - new Date(m.created_at).getTime() <= TAIL_WINDOW_MS);
  return [...history.slice(0, start), ...tail];
}

const flat = (s: string) => s.replace(/\s+/g, " ").trim();

/** Às vezes a IA escreve, chama uma ferramenta e reescreve o mesmo texto: evita mandar duas vezes. */
function addChunk(chunks: string[], text: string) {
  const n = flat(text);
  if (!n) return;
  const cur = flat(joinChunks(chunks));
  if (cur.includes(n)) return; // repetição
  if (cur && n.startsWith(cur)) chunks.length = 0; // reescreveu e completou: fica a versão nova
  chunks.push(text);
}

/** `state.sent` vira true assim que a primeira parte da resposta sai (para não repetir em nova tentativa). */
export async function runAgent(conv: Conversation, state: { sent: boolean } = { sent: false }): Promise<void> {
  const history = dropStaleTail(await recentMessages(conv.id, 30));
  const messages = toAnthropicMessages(history);
  if (!messages.length) return;
  // A última mensagem já é da Sara: não há nada novo para responder.
  if (messages[messages.length - 1].role === "assistant") return;

  const anthropic = client();
  const system = await systemBlocks(conv);
  // Junta o texto de todas as voltas: a IA às vezes começa a frase, chama uma ferramenta
  // e termina depois. Antes só a última volta era enviada e a frase saía cortada.
  const chunks: string[] = [];

  for (let i = 0; i < 4; i++) {
    // O Haiku 5.5 "pensa" antes de responder e esse raciocínio conta no max_tokens.
    // Com 1000 ele às vezes esgotava pensando e não escrevia nada. effort "low" é o indicado
    // para chat (mais rápido e barato); max_tokens alto dá folga sem custo extra se não usar.
    const res = await anthropic.messages.create({
      model: env.model,
      max_tokens: 16000,
      system,
      tools: TOOLS,
      messages,
      // SDK 0.40 ainda não tipa output_config; a API aceita o campo normalmente.
      ...({ output_config: { effort: "low" } } as object),
    });
    if (res.stop_reason === "max_tokens") console.warn("runAgent: resposta atingiu max_tokens", res.usage);
    const u = res.usage as Anthropic.Usage & { cache_creation_input_tokens?: number; cache_read_input_tokens?: number };
    console.log(
      `usage conv=${conv.id.slice(0, 8)} volta=${i} in=${u.input_tokens} cache_w=${u.cache_creation_input_tokens ?? 0} ` +
        `cache_r=${u.cache_read_input_tokens ?? 0} out=${u.output_tokens} stop=${res.stop_reason}`,
    );

    for (const b of res.content) if (b.type === "text") addChunk(chunks, b.text);

    if (res.stop_reason !== "tool_use") break;

    messages.push({ role: "assistant", content: res.content });
    const results: Anthropic.ToolResultBlockParam[] = [];

    for (const block of res.content) {
      if (block.type !== "tool_use") continue;
      const input = block.input as Record<string, string>;
      let result = "ok";
      try {
        if (block.name === "save_lead_info") {
          await updateConversation(conv.id, {
            ...(input.name ? { name: input.name } : {}),
            ...(input.interest ? { interest: input.interest } : {}),
            ...(input.stage ? { stage: input.stage } : {}),
            ...(input.notes ? { notes: input.notes } : {}),
            ...(input.email ? { email: input.email.trim().toLowerCase() } : {}),
            ...(input.city ? { city: input.city } : {}),
            ...(input.interested_in ? { interested_in: input.interested_in } : {}),
          });
          if (input.stage === "descartado") await setStatus(conv.id, "optout");
        } else if (block.name === "transfer_to_human") {
          await setStatus(conv.id, "human");
          await updateConversation(conv.id, { notes: `${input.reason} | ${input.summary}` });
          await notifyHuman(conv, input.reason, input.summary);
          result = "Conversa transferida. Avise o cliente que a equipe vai continuar.";
        } else if (block.name === "check_with_team") {
          const note = `Verificar: ${input.question}`;
          await updateConversation(conv.id, { notes: [conv.notes, note].filter(Boolean).join("\n") });
          await openQuestionTicket(conv, input.question, input.context);
          result = "Equipe avisada. Diga que vai verificar essa informação e já retorna, e continue ajudando no resto.";
        } else if (block.name === "send_to_finance") {
          await setStatus(conv.id, "human");
          await updateConversation(conv.id, {
            stage: "pronto_para_comprar",
            ...(input.offering ? { interested_in: input.offering } : {}),
            notes: [conv.notes, `Fechamento (${input.offering}): ${input.summary}`].filter(Boolean).join("\n"),
          });
          await notifyTeam(
            env.financePhone,
            conv,
            "💰 *Fechamento: lead decidiu participar*",
            `Quer: ${input.offering}\n${input.summary}`,
            "A IA enviou o formulário e está pausada nessa conversa. Continuem com o pagamento direto no chat dessa pessoa.",
          );
          result = "Encaminhado ao financeiro e IA pausada. Envie o formulário de inscrição (link da agenda, se houver) e avise com carinho que o financeiro vai seguir com ela para o pagamento.";
        } else {
          result = "ferramenta desconhecida";
        }
      } catch (e) {
        console.error("tool error", block.name, e);
        result = "erro ao executar a ferramenta";
      }
      results.push({ type: "tool_result", tool_use_id: block.id, content: result });
    }
    messages.push({ role: "user", content: results });
  }

  const replyText = joinChunks(chunks);
  if (!replyText) return;
  // Confere de novo logo antes de enviar (a Sara pode ter sido pausada enquanto a IA pensava).
  if (!(await canAutoSend(conv))) return;
  await deliverReply(conv, replyText, state);
}

/** Formata para o WhatsApp e envia em até 2 mensagens, registrando no histórico. */
export async function deliverReply(conv: Pick<Conversation, "id" | "phone">, text: string, state?: { sent: boolean }) {
  // WhatsApp usa *negrito* (um asterisco) e não entende títulos markdown.
  const replyText = text.replace(/\*\*(.+?)\*\*/g, "*$1*").replace(/^#{1,6}\s+/gm, "").trim();
  if (!replyText) return;
  // Quebra em até 2 mensagens para ficar natural no WhatsApp (o excedente vai junto da última).
  let parts = replyText.split(/\n{2,}/).map((p) => p.trim()).filter(Boolean);
  if (parts.length > 2) parts = [parts[0], parts.slice(1).join("\n\n")];
  for (const part of parts) {
    const delay = Math.min(10, Math.max(2, Math.round(part.length / 40)));
    const sentId = await sendText(conv.phone, part, delay);
    if (state) state.sent = true;
    await insertMessage(conv.id, "assistant", part, sentId);
  }
}
