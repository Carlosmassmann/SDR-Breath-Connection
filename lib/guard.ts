import { db, setStatus, Conversation } from "./db";
import { env } from "./env";
import { sendText } from "./zapi";

/**
 * Disjuntor de envios automáticos. Nada automático sai para leads se:
 *  - a Sara estiver pausada (pelo painel, pela variável SARA_PAUSED=1 ou pelo próprio disjuntor);
 *  - muitas conversas diferentes chegarem ao mesmo tempo (sinal de reenvio em massa ou bug).
 * Quando o disjuntor desarma, a Sara fica pausada até um humano retomar no painel.
 */

const WINDOW_MS = 10 * 60_000;
/** Conversas diferentes com mensagem de lead em 10 min que disparam a pausa geral. */
const MAX_CONVS = () => Number(process.env.GUARD_MAX_CONVS_10MIN ?? 12);
/** Respostas automáticas numa mesma conversa em 1 h (protege de loop com outro robô). */
const MAX_PER_CONV_HOUR = () => Number(process.env.GUARD_MAX_PER_CONV_HOUR ?? 15);

const KEY = "sara_pause";
type PauseState = { paused: boolean; reason?: string; at?: string; resumedAt?: string };

async function readState(): Promise<PauseState> {
  const { data, error } = await db().from("app_settings").select("value").eq("key", KEY).maybeSingle();
  if (error) {
    console.error("guard: app_settings indisponível", error.message);
    return { paused: false };
  }
  return ((data?.value as PauseState) ?? { paused: false });
}

async function writeState(s: PauseState) {
  const { error } = await db()
    .from("app_settings")
    .upsert({ key: KEY, value: s, updated_at: new Date().toISOString() });
  if (error) console.error("guard: falha ao gravar pausa", error.message);
}

export async function getPauseState() {
  if (process.env.SARA_PAUSED === "1") return { paused: true, reason: "Variável SARA_PAUSED=1 na Vercel" } as PauseState;
  return readState();
}

export async function pauseSara(reason: string) {
  const cur = await readState();
  await writeState({ ...cur, paused: true, reason, at: new Date().toISOString() });
}

export async function resumeSara() {
  // resumedAt: o pico que causou a pausa não conta de novo.
  await writeState({ paused: false, resumedAt: new Date().toISOString() });
}

async function notifyTeam(msg: string) {
  if (!env.handoffPhone) return;
  try {
    await sendText(env.handoffPhone, msg, 1);
  } catch (e) {
    console.error("guard: falha ao avisar equipe", e);
  }
}

/**
 * Chame imediatamente antes de qualquer envio automático para um lead.
 * Retorna true se pode enviar.
 */
export async function canAutoSend(conv: Pick<Conversation, "id" | "phone">): Promise<boolean> {
  const state = await getPauseState();
  if (state.paused) {
    console.warn(`guard: Sara pausada (${state.reason}); não envia para ${conv.id.slice(0, 8)}`);
    return false;
  }

  const now = Date.now();
  const since = new Date(Math.max(now - WINDOW_MS, state.resumedAt ? Date.parse(state.resumedAt) : 0)).toISOString();

  // 1) Pico de conversas diferentes chegando ao mesmo tempo.
  const { data: inbound, error } = await db()
    .from("messages")
    .select("conversation_id")
    .eq("role", "user")
    .gte("created_at", since)
    .limit(1000);
  if (error) {
    console.error("guard: falha ao contar mensagens; bloqueando por segurança", error.message);
    return false;
  }
  const convs = new Set((inbound ?? []).map((m) => m.conversation_id)).size;
  if (convs > MAX_CONVS()) {
    const reason = `${convs} conversas diferentes em 10 minutos (limite ${MAX_CONVS()})`;
    await pauseSara(reason);
    // Vários webhooks desarmam ao mesmo tempo: só quem gravar a marca desta janela avisa a equipe.
    const bucket = Math.floor(now / WINDOW_MS);
    const { error: markErr } = await db().from("app_settings").insert({ key: `pause_notice:${bucket}`, value: {} });
    if (!markErr) {
      await notifyTeam(
        `⚠️ *Sara pausada automaticamente*\n${reason}.\n\n` +
          `Isso costuma ser reenvio de mensagens antigas pelo WhatsApp ou um pico fora do normal. ` +
          `Nenhuma mensagem automática será enviada até alguém conferir e clicar em "Retomar Sara" no painel.`,
      );
    }
    console.warn("guard: disjuntor desarmado:", reason);
    return false;
  }

  // 2) Loop numa mesma conversa (ex.: outro robô respondendo a Sara).
  const { count } = await db()
    .from("messages")
    .select("id", { count: "exact", head: true })
    .eq("conversation_id", conv.id)
    .eq("role", "assistant")
    .gte("created_at", new Date(now - 60 * 60_000).toISOString());
  if ((count ?? 0) >= MAX_PER_CONV_HOUR()) {
    await setStatus(conv.id, "human");
    await notifyTeam(
      `⚠️ *Sara pausada em uma conversa*\nContato: ${conv.phone}\n` +
        `Foram ${count} respostas automáticas em 1 hora (possível loop com outro robô). ` +
        `Confiram o chat; para devolver para a IA, use o painel.`,
    );
    console.warn(`guard: conversa ${conv.id.slice(0, 8)} pausada por excesso de respostas`);
    return false;
  }
  return true;
}
