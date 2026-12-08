import type Anthropic from "@anthropic-ai/sdk";
import { client, deliverReply, toAnthropicMessages } from "./agent";
import { db, recentMessages, setStatus, Conversation } from "./db";
import { env } from "./env";
import { systemBlocks } from "./prompt";
import { leadLabel, openTickets, sendToOperator, Ticket, updateTicket, closeOpenTickets } from "./tickets";
import { transcribeAudio } from "./transcribe";
import type { ZapiIncoming } from "./zapi";

/** Mensagem vem do celular do Juliano (operador)? */
export function isOperator(phone: string | undefined) {
  if (!phone) return false;
  const d = phone.replace(/\D/g, "");
  return env.operatorPhones.includes(d);
}

const norm = (s: string) =>
  s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();

const APPROVE = /^(ok|okay|okk+|sim|pode|pode (enviar|mandar)|envia|enviar|manda|aprovad[oa]|aprovo|isso|perfeito|show|👍|✅)\b[\s!.]*(#\s*\d+)?[\s!.]*$/u;
const CONTINUE = /^(continuar|continua|pode continuar|sara continua|volta|voltar)\b/;
const TAKEOVER = /^(assumo|assumir|eu assumo|deixa comigo|equipe|para|parar)\b/;
const CANCEL = /^(cancelar|cancela|ignorar|ignora|descartar)\b/;
const HELP = /^(ajuda|chamados|abertos|pendentes|\?)\s*$/;

async function conversationOf(t: Ticket) {
  const { data } = await db().from("conversations").select("*").eq("id", t.conversation_id).maybeSingle();
  return (data as Conversation) ?? null;
}

function listText(tickets: Ticket[], convs: Map<string, Conversation>) {
  return tickets
    .map((t) => {
      const c = convs.get(t.conversation_id);
      const what = t.kind === "duvida" ? (t.status === "aguardando_aprovacao" ? "aguardando seu ok" : `dúvida: ${t.question}`) : "atendimento humano detectado";
      return `• #${t.id} ${c ? leadLabel(c) : "?"}: ${what}`;
    })
    .join("\n");
}

async function askWhich(tickets: Ticket[], intro: string) {
  const convs = new Map<string, Conversation>();
  for (const t of tickets) {
    const c = await conversationOf(t);
    if (c) convs.set(c.id, c);
  }
  await sendToOperator(`${intro}\n\n${listText(tickets, convs)}\n\nInclua o número do chamado, ex.: *ok #${tickets[0].id}*.`);
}

/** A Sara escreve a resposta para o lead a partir do que o Juliano disse. */
async function draftReply(conv: Conversation, t: Ticket, answer: string, previousDraft: string | null) {
  const history = await recentMessages(conv.id, 20);
  const messages = toAnthropicMessages(history);
  const instruction =
    `[Mensagem interna da equipe, não é do cliente]\n` +
    `O cliente perguntou: "${t.question}". A equipe respondeu: "${answer}".\n` +
    (previousDraft ? `Rascunho anterior (a equipe pediu ajuste): "${previousDraft}".\n` : "") +
    `Escreva agora a mensagem que você vai enviar ao cliente com essa resposta, no seu tom (curta, direta, simpática). ` +
    `Use só o que a equipe disse; não invente nada além disso. Responda apenas com o texto da mensagem, sem comentários.`;
  const last = messages[messages.length - 1];
  if (last && last.role === "user" && typeof last.content === "string") last.content += `\n\n${instruction}`;
  else messages.push({ role: "user", content: instruction });
  if (messages[0]?.role !== "user") messages.unshift({ role: "user", content: "(início da conversa)" });

  const res = await client().messages.create({
    model: env.model,
    max_tokens: 8000,
    system: await systemBlocks(conv),
    messages,
    ...({ output_config: { effort: "low" } } as object),
  } as Anthropic.MessageCreateParamsNonStreaming);
  return res.content
    .filter((b): b is Anthropic.TextBlock => b.type === "text")
    .map((b) => b.text)
    .join("\n")
    .trim();
}

async function approve(t: Ticket) {
  const conv = await conversationOf(t);
  if (!conv || !t.draft) {
    await sendToOperator(`Não encontrei o rascunho do chamado #${t.id}.`);
    return;
  }
  // Aprovado por um humano: envia mesmo com o disjuntor geral (é uma resposta única e autorizada).
  await deliverReply(conv, t.draft);
  await updateTicket(t.id, { status: "fechado" });
  await closeOpenTickets(conv.id, "humano");
  await setStatus(conv.id, "ai");
  await sendToOperator(`✅ Enviado para ${leadLabel(conv)} (#${t.id}). A Sara segue o atendimento.`);
}

/**
 * Mensagem do Juliano para o número da Breath: resposta de dúvida, aprovação, ou decisão
 * sobre um atendimento humano detectado. Nunca é tratada como lead.
 */
export async function handleOperatorMessage(p: ZapiIncoming) {
  // Idempotência: o webhook pode chegar 2x.
  if (p.messageId) {
    const { error } = await db().from("app_settings").insert({ key: `op_msg:${p.messageId}`, value: {} });
    if (error?.code === "23505") return;
  }

  let text = p.text?.message?.trim() ?? "";
  let heard = "";
  if (!text && p.audio) {
    const tr = await transcribeAudio(p.audio.audioUrl);
    if (!tr) {
      await sendToOperator(
        env.openaiKey
          ? "Não consegui transcrever esse áudio 😕 Pode mandar de novo ou por texto?"
          : "Recebi o áudio, mas a transcrição de áudio ainda não está ativada. Pode mandar por texto?",
      );
      return;
    }
    text = tr;
    heard = tr;
  }
  if (!text) return;

  const n = norm(text);
  const code = Number(/#\s*(\d+)/.exec(text)?.[1] ?? NaN);
  const all = await openTickets();

  if (HELP.test(n)) {
    if (!all.length) await sendToOperator("Nenhum chamado aberto no momento ✅");
    else await askWhich(all, "Chamados abertos:");
    return;
  }

  const pick = async (pool: Ticket[], intro: string) => {
    if (Number.isFinite(code)) {
      const t = all.find((x) => x.id === code) ?? null;
      if (!t) await sendToOperator(`Não encontrei o chamado #${code} aberto.`);
      return t;
    }
    if (pool.length === 1) return pool[0];
    if (pool.length > 1) await askWhich(pool, intro);
    return null;
  };

  if (!all.length) {
    await sendToOperator("Não há chamados abertos no momento. Quando a Sara precisar de você, ela te chama aqui 🙂");
    return;
  }

  // 1) Aprovação de rascunho
  if (APPROVE.test(n)) {
    const t = await pick(all.filter((x) => x.status === "aguardando_aprovacao"), "Qual resposta você quer aprovar?");
    if (!t) {
      if (!Number.isFinite(code) && !all.some((x) => x.status === "aguardando_aprovacao"))
        await sendToOperator("Não tem nenhuma resposta esperando aprovação. Para responder uma dúvida, mande o conteúdo da resposta.");
      return;
    }
    if (t.status !== "aguardando_aprovacao") {
      await sendToOperator(`O chamado #${t.id} ainda não tem rascunho. Mande a resposta para eu montar.`);
      return;
    }
    await approve(t);
    return;
  }

  // 2) Sara volta a atender (após humano detectado)
  if (CONTINUE.test(n)) {
    const t = await pick(all.filter((x) => x.kind === "humano"), "Em qual conversa a Sara deve voltar?");
    if (!t) return;
    const conv = await conversationOf(t);
    await updateTicket(t.id, { status: "fechado" });
    if (conv) {
      await setStatus(conv.id, "ai");
      await sendToOperator(`👍 A Sara voltou a atender ${leadLabel(conv)} (#${t.id}).`);
    }
    return;
  }

  // 3) Equipe assume
  if (TAKEOVER.test(n)) {
    const t = await pick(all, "Qual conversa você vai assumir?");
    if (!t) return;
    const conv = await conversationOf(t);
    await updateTicket(t.id, { status: "fechado" });
    if (conv) {
      await setStatus(conv.id, "human");
      await closeOpenTickets(conv.id);
      await sendToOperator(`👍 ${leadLabel(conv)} fica com a equipe (#${t.id}). A Sara não responde mais esse lead até alguém devolver pelo painel.`);
    }
    return;
  }

  // 4) Cancelar chamado
  if (CANCEL.test(n)) {
    const t = await pick(all, "Qual chamado você quer cancelar?");
    if (!t) return;
    await updateTicket(t.id, { status: "fechado" });
    if (t.kind === "humano") {
      await sendToOperator(`Chamado #${t.id} fechado. A Sara continua pausada nesse lead; para ela voltar, use *continuar* ou o painel.`);
    } else {
      await sendToOperator(`Chamado #${t.id} fechado sem resposta ao cliente.`);
    }
    return;
  }

  // 5) Resposta (ou correção) para uma dúvida
  const t = await pick(all.filter((x) => x.kind === "duvida"), "Recebi sua resposta. Ela é para qual dúvida? Mande de novo com o número:");
  if (!t) {
    if (!Number.isFinite(code) && !all.some((x) => x.kind === "duvida"))
      await sendToOperator("Não tem dúvida aberta. Para os chamados de atendimento humano, responda *continuar #N* ou *assumo #N*.");
    return;
  }
  if (t.kind !== "duvida") {
    await sendToOperator(`O chamado #${t.id} é de atendimento humano. Responda *continuar #${t.id}* ou *assumo #${t.id}*.`);
    return;
  }
  const conv = await conversationOf(t);
  if (!conv) return;
  const answer = text.replace(/#\s*\d+/, "").trim();
  const draft = await draftReply(conv, t, answer, t.draft);
  if (!draft) {
    await sendToOperator(`Não consegui montar a resposta do #${t.id}. Tenta de novo?`);
    return;
  }
  await updateTicket(t.id, { status: "aguardando_aprovacao", answer, draft });
  const many = all.filter((x) => x.status === "aguardando_aprovacao" && x.id !== t.id).length > 0;
  await sendToOperator(
    (heard ? `🎙️ Entendi do seu áudio: "${heard}"\n\n` : "") +
      `✍️ *Resposta para ${leadLabel(conv)}* (#${t.id})\n\n${draft}\n\n` +
      `Responda *ok${many ? ` #${t.id}` : ""}* para enviar, ou mande a correção (texto ou áudio).`,
  );
}
