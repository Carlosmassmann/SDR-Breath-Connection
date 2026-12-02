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
      "Passa a conversa para a equipe humana e pausa a IA nesta conversa. Use quando faltar informação, houver tema de saúde, pedido de humano, problema de acesso/cobrança/reembolso, ou lead pronto para fechar.",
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
];

const client = () => new Anthropic({ apiKey: env.anthropicKey });

/** Converte o histórico em turnos alternados user/assistant (a API exige). */
function toAnthropicMessages(history: StoredMessage[]): Anthropic.MessageParam[] {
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

export async function runAgent(conv: Conversation): Promise<void> {
  const history = await recentMessages(conv.id, 30);
  const messages = toAnthropicMessages(history);
  if (!messages.length) return;

  const anthropic = client();
  const system = await systemBlocks();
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

    for (const b of res.content) if (b.type === "text" && b.text.trim()) chunks.push(b.text);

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

  // Quebra em até 3 mensagens para ficar natural no WhatsApp (o excedente vai junto da última).
  let parts = replyText.split(/\n{2,}/).map((p) => p.trim()).filter(Boolean);
  if (parts.length > 3) parts = [...parts.slice(0, 2), parts.slice(2).join("\n\n")];
  for (const part of parts) {
    const delay = Math.min(10, Math.max(2, Math.round(part.length / 40)));
    const sentId = await sendText(conv.phone, part, delay);
    await insertMessage(conv.id, "assistant", part, sentId);
  }
}
