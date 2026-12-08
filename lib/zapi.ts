import { createHmac, timingSafeEqual } from "crypto";
import { env } from "./env";

/** Formato interno normalizado das mensagens vindas do webhook. */
export type ZapiIncoming = {
  messageId?: string;
  phone?: string;
  fromMe?: boolean;
  fromApi?: boolean; // só existe no formato Z_API
  isGroup?: boolean;
  senderName?: string;
  chatName?: string;
  text?: { message?: string };
  audio?: { audioUrl?: string };
  image?: { imageUrl?: string; caption?: string };
  document?: { documentUrl?: string };
  /** Hora original da mensagem no WhatsApp (ms). Mensagens reenviadas após reconexão chegam com hora antiga. */
  sentAt?: number;
};

/** Aceita segundos ou milissegundos. */
const toMs = (v: unknown) => {
  const n = Number(v);
  if (!Number.isFinite(n) || n <= 0) return undefined;
  return n < 1e12 ? n * 1000 : n;
};

const digits = (v: unknown) => String(v ?? "").replace(/\D/g, "");

/**
 * Aceita os dois formatos de webhook do Omni:
 *  - DEFAULT: { messageEventType, message: { sender, recipient, metadata.from_me, contents[] } }
 *  - Z_API:   { type: "ReceivedCallback", phone, fromMe, text.message, ... }
 * Retorna null se o evento não é uma mensagem recebida/enviada.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function normalizeWebhook(raw: any, idempotencyKey?: string | null): ZapiIncoming | null {
  if (!raw || typeof raw !== "object") return null;

  // Formato Z_API (clássico)
  if (raw.type === "ReceivedCallback") {
    if (raw.isGroup || raw.isNewsletter || raw.broadcast) return null;
    return {
      messageId: raw.messageId,
      phone: digits(raw.phone),
      fromMe: !!raw.fromMe,
      fromApi: !!raw.fromApi,
      senderName: raw.senderName,
      chatName: raw.chatName,
      text: raw.text,
      audio: raw.audio,
      image: raw.image,
      document: raw.document,
      sentAt: toMs(raw.momment ?? raw.moment),
    };
  }

  // Formato DEFAULT do Omni
  const evt = raw.messageEventType;
  const m = raw.message;
  // O Omni às vezes manda só { message: {...} }, sem messageEventType.
  if (!m || typeof m !== "object") return null;
  if (evt && !/MESSAGE_RECEIVED/.test(String(evt))) return null;
  const ext = Array.isArray(m.contents) ? m.contents[0]?.external_information : undefined;
  if (ext?.is_status_reply) return null;

  // GRUPOS: qualquer sinal de grupo/canal/lista em qualquer campo (menos o texto) -> ignora.
  // No Omni, mensagem de grupo chega com o sender = participante, então só checar o
  // identifier do remetente não basta.
  const meta = JSON.stringify({ ...raw, message: { ...m, contents: (m.contents ?? []).map((c: any) => ({ ...c, message: undefined, caption: undefined })) } });
  if (/@g\.us|@newsletter|@broadcast|"is_?group"\s*:\s*true|"isGroup"\s*:\s*true|"(chat_?type|type|kind)"\s*:\s*"group"|"group_?(id|jid|name)"\s*:\s*"[^"]/i.test(meta))
    return null;

  const fromMe = !!(m.metadata?.from_me ?? m.metadata?.fromMe ?? ext?.from_me);
  const other = fromMe ? m.recipient : m.sender;
  const phone = digits(other?.identifier);
  if (!phone || String(other?.identifier ?? "").includes("@g.us")) return null; // grupo

  const first = Array.isArray(m.contents) ? m.contents[0] : undefined;
  const out: ZapiIncoming = {
    messageId: m._id ?? m.id ?? m.message_id ?? m.messageId ?? first?.id ?? idempotencyKey ?? undefined,
    phone,
    fromMe,
    fromApi: !!m.metadata?.from_api,
    senderName: m.sender?.name,
    chatName: other?.name,
    sentAt: toMs(m.metadata?.moment ?? m.metadata?.momment),
  };
  const type = String(first?.type ?? "").toUpperCase();
  if (typeof first?.message === "string") out.text = { message: first.message };
  else if (type.includes("AUDIO") || type.includes("VOICE") || type.includes("PTT"))
    out.audio = { audioUrl: first?.url ?? first?.media_url ?? first?.mediaUrl ?? m.attachments?.[0]?.url };
  else if (type.includes("IMAGE")) out.image = { imageUrl: first?.url, caption: first?.caption };
  else if (type.includes("DOC")) out.document = { documentUrl: first?.url };
  return out;
}

/** Verifica x-webhook-signature (HMAC-SHA256). Só é chamada se OMNI_WEBHOOK_SECRET existir. */
export function verifySignature(rawBody: string, signature: string | null, idempotencyKey: string | null) {
  if (!signature || !idempotencyKey) return false;
  const t = /t=(\d+)/.exec(signature)?.[1];
  const v1 = /v1=([0-9a-f]+)/i.exec(signature)?.[1];
  if (!t || !v1) return false;
  if (Math.abs(Date.now() / 1000 - Number(t)) > 300) return false;
  const parts = idempotencyKey.split(":");
  const offset = parts.pop() ?? "";
  const partition = parts.pop() ?? "";
  const topic = parts.join(":");
  const signed = [t, topic, partition, offset, rawBody].join("\n");
  const expected = createHmac("sha256", env.omniWebhookSecret).update(signed).digest("hex");
  const a = Buffer.from(expected);
  const b = Buffer.from(v1);
  return a.length === b.length && timingSafeEqual(a, b);
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Envia texto pelo Omni. Retorna o messageId (se a API devolver). */
export async function sendText(phone: string, message: string, delayTyping = 2): Promise<string | undefined> {
  const typing = Math.max(1, Math.min(15, Math.round(delayTyping)));

  // Com o token do canal: rota de compatibilidade Z-API, que mostra "digitando..." de verdade.
  if (env.omniChannelToken) {
    const res = await fetch(
      `https://zapi.omni.z-api.io/channels/${env.omniChannelId}/token/${env.omniChannelToken}/send-text`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${env.omniSecretKey}` },
        body: JSON.stringify({ phone, message, delayTyping: typing }),
      },
    );
    if (res.ok) {
      const data = (await res.json().catch(() => ({}))) as { messageId?: string; id?: string };
      return data.messageId ?? data.id;
    }
    const body = await res.text().catch(() => "");
    console.error(`Omni send-text (Z-API) falhou (${res.status}): ${body}. Usando a rota padrão.`);
  }

  // Rota padrão do Omni: não tem "digitando..."; simulamos com uma pausa curta.
  // Pausa curta (o processamento todo precisa caber nos 60 s da função na Vercel).
  await sleep(Math.min(typing, 4) * 1000);
  const res = await fetch(`https://api.omni.z-api.io/v1/channels/${env.omniChannelId}/messages`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${env.omniSecretKey}`,
    },
    body: JSON.stringify({
      recipient: { identifier: phone },
      content: { type: "TEXT", body: { message } },
    }),
  });
  if (!res.ok) {
    const body = await res.text().catch(() => "");
    throw new Error(`Omni send falhou (${res.status}): ${body}`);
  }
  const data = (await res.json().catch(() => ({}))) as { messageId?: string };
  return data.messageId;
}

/** Envia um documento (PDF) por URL pública pelo Omni. Retorna o messageId. */
export async function sendDocument(
  phone: string,
  url: string,
  fileName: string,
  caption?: string,
): Promise<string | undefined> {
  const m = /^(.*?)(?:\.([a-z0-9]{2,5}))?$/i.exec(fileName.trim()) ?? [];
  const name = (m[1] || "documento").trim();
  const extension = (m[2] || "pdf").toLowerCase();
  const res = await fetch(`https://api.omni.z-api.io/v1/channels/${env.omniChannelId}/messages`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${env.omniSecretKey}` },
    body: JSON.stringify({
      recipient: { identifier: phone },
      content: { type: "DOCUMENT", attachments: [{ url, name, extension, ...(caption ? { caption } : {}) }] },
    }),
  });
  if (!res.ok) {
    const body = await res.text().catch(() => "");
    throw new Error(`Omni send document falhou (${res.status}): ${body}`);
  }
  const data = (await res.json().catch(() => ({}))) as { messageId?: string };
  return data.messageId;
}
