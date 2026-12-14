import { env } from "./env";
import {
  Conversation,
  enableBot,
  findConversation,
  insertMessage,
  recentMessages,
  setStatus,
  upsertConversation,
} from "./db";
import { runAgent } from "./agent";
import { sendText, ZapiIncoming } from "./zapi";
import { campaignBySource, campaignOffering, detectCampaign, tagAdLead } from "./traffic";
import { sendCampaignWelcome } from "./welcome";
import { canAutoSend } from "./guard";
import { handleOperatorMessage, isOperator } from "./operator";
import { openTakeoverTicket } from "./tickets";


/** Roda a IA; se falhar, tenta de novo uma vez e, se falhar de novo, avisa a equipe (o lead não fica no vácuo sem ninguém saber). */
async function runAgentSafe(conv: Conversation) {
  const state = { sent: false };
  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      await runAgent(conv, state);
      return;
    } catch (e) {
      console.error(`runAgent falhou (tentativa ${attempt})`, e);
      // A resposta já chegou ao lead (falhou só depois, ex.: ao gravar): não repete nem alarma.
      if (state.sent) return;
      if (attempt === 1) await sleep(3000);
    }
  }
  if (env.handoffPhone) {
    await sendText(
      env.handoffPhone,
      `⚠️ *A Sara não conseguiu responder*\nContato: ${conv.name ? `${conv.name} (${conv.phone})` : conv.phone}\nRespondam direto no WhatsApp.`,
      1,
    ).catch(() => {});
  }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Mensagens mais antigas que isso (ex.: reenviadas quando o WhatsApp reconecta) só são salvas, sem resposta. */
const MAX_AGE_MS = 10 * 60_000;
const isStale = (p: ZapiIncoming) => !!p.sentAt && Date.now() - p.sentAt > MAX_AGE_MS;

const describe = (p: ZapiIncoming) =>
  p.text?.message?.trim() ||
  (p.audio ? "[o contato enviou um áudio]" : p.image ? "[o contato enviou uma imagem]" : p.document ? "[o contato enviou um documento]" : "");

const OPT_OUT = /^\s*(parar|pare|sair|cancelar inscri[cç][aã]o|n[aã]o quero (mais )?receber)\s*[.!]*\s*$/i;

/** Mensagem enviada pelo humano direto no celular do número conectado. */
export async function handleHumanOutbound(p: ZapiIncoming) {
  if (!p.phone || p.isGroup) return;
  // Conversa com o Juliano (chamados que a própria Sara manda): não é atendimento de lead.
  if (isOperator(p.phone)) return;
  // Áudio/imagem mandados pela equipe também contam como atendimento humano.
  // Documento não: o PDF das boas-vindas é enviado por nós e volta como eco.
  const text = p.text?.message?.trim() || (p.audio ? "[áudio enviado pela equipe]" : p.image ? "[imagem enviada pela equipe]" : "");
  if (!text) return;
  // Eco das nossas próprias respostas (o Omni DEFAULT não diferencia bot de humano).
  // Espera um pouco: o eco pode chegar antes de terminarmos de gravar a mensagem enviada,
  // e aí a conversa seria pausada como se um humano tivesse respondido.
  await sleep(4000);
  const prior = await findConversation(p.phone);
  if (prior) {
    const last = await recentMessages(prior.id, 8);
    if (last.some((m) => m.role === "assistant" && (m.content === text || (p.messageId && m.zapi_message_id === p.messageId)))) return;
  }

  if (isStale(p)) {
    // Histórico reenviado na reconexão: registra se a conversa existe, sem mudar o status.
    if (prior) await insertMessage(prior.id, "human", text, p.messageId);
    return;
  }

  const isIa = /^\/ia\s*$/i.test(text);
  if (env.mode === "test" && !isIa) {
    const existing = await findConversation(p.phone);
    if (!existing?.bot_enabled) return; // modo teste: ignora chats não habilitados
  }
  const conv = await upsertConversation(p.phone, p.chatName);

  if (isIa) {
    await enableBot(conv.id); // /ia também habilita o chat no modo teste
    return;
  }
  if (/^\/humano\s*$/i.test(text)) {
    await setStatus(conv.id, "human");
    return;
  }
  // Humano respondeu: a Sara pausa na hora e pergunta ao Juliano se volta a atender.
  await insertMessage(conv.id, "human", text, p.messageId);
  if (conv.status === "ai") {
    await setStatus(conv.id, "human");
    const what = p.audio ? "um *áudio*" : p.image ? "uma *imagem*" : `a mensagem "${text.slice(0, 120)}"`;
    await openTakeoverTicket(conv, what).catch((e) => console.error("openTakeoverTicket", e));
  }
}

/** Mensagem recebida de um lead/aluno. */
export async function handleInbound(p: ZapiIncoming) {
  if (!p.phone || !p.messageId) return;
  console.log(`inbound idade=${p.sentAt ? Math.round((Date.now() - p.sentAt) / 1000) + "s" : "?"}`);

  // Juliano falando com a Sara (respostas de dúvidas, aprovações, continuar/assumir).
  if (isOperator(p.phone)) {
    if (!isStale(p)) await handleOperatorMessage(p);
    return;
  }

  // Leads de campanhas de tráfego (Retiro, Buteyko...): sempre entram no CRM. A IA só responde
  // se TRAFFIC_AUTOREPLY estiver ligado E a oferta da campanha estiver ativa na agenda
  // (não rascunho/encerrada). Números de teste enxergam ofertas em rascunho, para testar.
  const isTester = env.testPhones.includes(p.phone.replace(/\D/g, ""));
  const known = await findConversation(p.phone);
  // Frase do anúncio a qualquer momento, ou primeiro contato que cita o produto.
  const hit = detectCampaign(p.text?.message, !known);
  const campaign = hit ?? campaignBySource(known?.source);

  // Mensagem antiga (reenvio de histórico quando o WhatsApp reconecta): só guarda no CRM, sem responder.
  if (isStale(p)) {
    if (!known && !hit) return;
    const c = known ?? (await upsertConversation(p.phone, p.senderName ?? p.chatName));
    if (hit) await tagAdLead(c, hit);
    const t = describe(p);
    if (t) await insertMessage(c.id, "user", t, p.messageId);
    console.log(`mensagem antiga ignorada (${Math.round((Date.now() - p.sentAt!) / 60000)} min)`);
    return;
  }
  if (campaign) {
    const c = known ?? (await upsertConversation(p.phone, p.senderName ?? p.chatName));
    if (hit) await tagAdLead(c, hit);
    const saveOnly = async () => {
      const t = describe(p);
      if (t) await insertMessage(c.id, "user", t, p.messageId);
    };
    const offering = await campaignOffering(campaign, isTester);
    // Oferta da campanha em rascunho/encerrada: ninguém recebe resposta automática sobre ela.
    if (!offering && !isTester && (hit || !c.bot_enabled)) {
      await saveOnly();
      return;
    }
    if (!env.trafficAutoreply && !isTester) {
      await saveOnly();
      return;
    }
    if (env.trafficAutoreply && hit && !c.bot_enabled) await enableBot(c.id);

    // Boas-vindas do anúncio (texto + PDF) no primeiro contato. Números de teste recebem
    // sempre que mandarem a frase, para poder testar.
    if (hit) {
      const history = await recentMessages(c.id, 5);
      const firstContact = !history.some((m) => m.role !== "user");
      if (firstContact || isTester) {
        const t = p.text?.message?.trim() || "[mensagem do anúncio]";
        if (!(await insertMessage(c.id, "user", t, p.messageId))) return; // retry do webhook
        await sleep(env.debounceMs); // deixa a pessoa terminar de escrever
        const fresh = await upsertConversation(p.phone);
        if (fresh.status !== "ai") return;
        // Outra entrega do mesmo webhook (ou a pessoa mandou a frase 2x) já respondeu: não duplica.
        const after = await recentMessages(c.id, 5);
        if (!isTester && after.some((m) => m.role !== "user")) return;
        if (!(await canAutoSend(fresh))) return;
        if (offering) {
          await sendCampaignWelcome(fresh, p.phone, offering, p.senderName ?? p.chatName);
          if (!fresh.bot_enabled) await enableBot(fresh.id);
          return;
        }
        // Número de teste sem oferta cadastrada: segue o fluxo normal (a IA responde).
        await runAgentSafe(fresh);
        return;
      }
    }
    // Lead do anúncio capturado antes da ativação (sem bot_enabled): segue com a equipe.
    // Só salva a mensagem; a IA atende apenas quem chegar pelo anúncio depois de ativar.
    if (env.trafficAutoreply && !hit && !c.bot_enabled && !isTester) {
      await saveOnly();
      return;
    }
  }

  if (env.mode === "test") {
    const incoming = p.text?.message?.trim().toLowerCase();
    const allowed = env.testPhones.includes(p.phone.replace(/\D/g, ""));
    const isCode = !!env.activationCode && incoming === env.activationCode;
    const existing = await findConversation(p.phone);
    if (!existing?.bot_enabled && !allowed && !isCode) return; // lead real: ignora sem nem gravar
    if (isCode) {
      const c = await upsertConversation(p.phone, p.senderName ?? p.chatName);
      await enableBot(c.id);
      await sendText(p.phone, "Modo teste ativado para este chat. Pode conversar como se fosse um lead! 🌿", 1);
      return;
    }
    if (allowed && !existing?.bot_enabled) {
      const c = await upsertConversation(p.phone, p.senderName ?? p.chatName);
      await enableBot(c.id);
    }
  }

  const conv = await upsertConversation(p.phone, p.senderName ?? p.chatName);

  let text = p.text?.message?.trim();
  if (!text) {
    if (p.audio) text = "[o contato enviou um áudio]";
    else if (p.image) text = p.image.caption ? `[imagem] ${p.image.caption}` : "[o contato enviou uma imagem]";
    else if (p.document) text = "[o contato enviou um documento]";
    else return;
  }

  const isNew = await insertMessage(conv.id, "user", text, p.messageId);
  if (!isNew) return; // retry do webhook

  if (conv.status === "human" || conv.status === "optout") return;

  if (OPT_OUT.test(text)) {
    await setStatus(conv.id, "optout");
    await sendText(p.phone, "Tudo bem, não vou mais te enviar mensagens por aqui. Se precisar, é só chamar. 🌿", 2);
    return;
  }

  // Áudio/mídia sem texto: pede texto em vez de adivinhar.
  if (!p.text?.message) {
    if (!(await canAutoSend(conv))) return;
    await sendText(p.phone, "Recebi aqui! Consegue me contar por texto o que você precisa? Assim te ajudo mais rápido.", 2);
    await insertMessage(conv.id, "assistant", "Recebi aqui! Consegue me contar por texto o que você precisa? Assim te ajudo mais rápido.");
    return;
  }

  // Debounce: espera o lead terminar de digitar várias mensagens seguidas.
  await sleep(env.debounceMs);
  const latest = (await recentMessages(conv.id, 1))[0];
  if (!latest || latest.zapi_message_id !== p.messageId) return; // outra mensagem chegou depois (ou já respondemos)

  // Rechecar status (humano pode ter assumido durante a espera).
  const fresh = await upsertConversation(p.phone);
  if (fresh.status !== "ai") return;
  if (!(await canAutoSend(fresh))) return;

  await runAgentSafe(fresh);
}
