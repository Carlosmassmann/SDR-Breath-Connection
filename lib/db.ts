import { createClient, SupabaseClient } from "@supabase/supabase-js";
import { env } from "./env";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let _client: SupabaseClient<any, "public", any> | null = null;
export function db() {
  if (!_client) {
    _client = createClient(env.supabaseUrl, env.supabaseKey, {
      auth: { persistSession: false },
    });
  }
  return _client;
}

export type ConversationStatus = "ai" | "human" | "optout";

export type Conversation = {
  id: string;
  phone: string;
  name: string | null;
  status: ConversationStatus;
  stage: string;
  interest: string | null;
  notes: string | null;
  bot_enabled: boolean;
  email?: string | null;
  city?: string | null;
  interested_in?: string | null;
  source?: string | null;
  last_message_at?: string | null;
  created_at?: string | null;
};

export type StoredMessage = {
  id: string;
  role: "user" | "assistant" | "human";
  content: string;
  zapi_message_id: string | null;
  created_at: string;
};

export async function upsertConversation(phone: string, name?: string | null) {
  const { data: existing } = await db()
    .from("conversations")
    .select("*")
    .eq("phone", phone)
    .maybeSingle();
  if (existing) {
    const conv = existing as unknown as Conversation;
    if (name && !conv.name) {
      await db().from("conversations").update({ name }).eq("id", conv.id);
      conv.name = name;
    }
    return conv;
  }
  const { data, error } = await db()
    .from("conversations")
    .insert({ phone, name: name ?? null })
    .select("*")
    .single();
  if (error) {
    // Duas mensagens do mesmo número novo chegaram juntas: a outra já criou a conversa.
    if (error.code === "23505") {
      const again = await findConversation(phone);
      if (again) return again;
    }
    throw error;
  }
  return data as unknown as Conversation;
}

/** Retorna false se a mensagem já foi processada (idempotência do webhook). */
export async function insertMessage(
  conversationId: string,
  role: StoredMessage["role"],
  content: string,
  zapiMessageId?: string | null,
) {
  const { error } = await db().from("messages").insert({
    conversation_id: conversationId,
    role,
    content,
    zapi_message_id: zapiMessageId ?? null,
  });
  if (error) {
    if (error.code === "23505") return false; // unique violation
    throw error;
  }
  await db()
    .from("conversations")
    .update({ last_message_at: new Date().toISOString() })
    .eq("id", conversationId);
  return true;
}

export async function recentMessages(conversationId: string, limit = 30) {
  const { data, error } = await db()
    .from("messages")
    .select("id, role, content, zapi_message_id, created_at")
    .eq("conversation_id", conversationId)
    .order("created_at", { ascending: false })
    .limit(limit);
  if (error) throw error;
  return ((data ?? []) as unknown as StoredMessage[]).reverse();
}

export async function setStatus(conversationId: string, status: ConversationStatus) {
  await db().from("conversations").update({ status }).eq("id", conversationId);
}

export async function updateConversation(
  conversationId: string,
  patch: Partial<Pick<Conversation, "name" | "stage" | "interest" | "notes" | "email" | "city" | "interested_in">>,
) {
  await db().from("conversations").update(patch).eq("id", conversationId);
}

export async function findConversation(phone: string) {
  const { data } = await db().from("conversations").select("*").eq("phone", phone).maybeSingle();
  return (data as unknown as Conversation) ?? null;
}

export async function enableBot(conversationId: string) {
  await db().from("conversations").update({ bot_enabled: true, status: "ai" }).eq("id", conversationId);
}
