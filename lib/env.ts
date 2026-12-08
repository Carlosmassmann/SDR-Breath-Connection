/** Celular BR com e sem o nono dígito (o WhatsApp às vezes manda sem o 9). */
export function phoneVariants(raw: string): string[] {
  const d = raw.replace(/\D/g, "");
  if (!d) return [];
  if (/^55\d{2}9\d{8}$/.test(d)) return [d, d.slice(0, 4) + d.slice(5)];
  if (/^55\d{2}[6-9]\d{7}$/.test(d)) return [d, d.slice(0, 4) + "9" + d.slice(4)];
  return [d];
}

function required(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`Variável de ambiente ausente: ${name}`);
  return v;
}

export const env = {
  // Z-API Omni (painel: conexão > Details > Channel ID; Secret Key em Segurança)
  get omniChannelId() { return required("OMNI_CHANNEL_ID"); },
  get omniSecretKey() { return required("OMNI_SECRET_KEY"); },
  // Opcional: token do canal (rota de compatibilidade Z-API). Com ele, o envio mostra "digitando...".
  get omniChannelToken() { return process.env.OMNI_CHANNEL_TOKEN || ""; },
  // Opcional: segredo de assinatura HMAC do webhook (aparece uma vez ao criar o webhook com signing)
  get omniWebhookSecret() { return process.env.OMNI_WEBHOOK_SECRET || ""; },
  get webhookSecret() { return required("WEBHOOK_SECRET"); },
  get anthropicKey() { return required("ANTHROPIC_API_KEY"); },
  get model() { return process.env.ANTHROPIC_MODEL || "claude-haiku-5-5"; },
  get supabaseUrl() { return required("SUPABASE_URL"); },
  get supabaseKey() { return required("SUPABASE_SERVICE_ROLE_KEY"); },
  get handoffPhone() { return process.env.HANDOFF_PHONE || ""; },
  // Quem responde às dúvidas da Sara e aprova as respostas (Juliano).
  // Sem OPERATOR_PHONE, os chamados vão para o HANDOFF_PHONE, mas só como aviso (sem comandos).
  get operatorPhone() { return (process.env.OPERATOR_PHONE || process.env.HANDOFF_PHONE || "").replace(/\D/g, ""); },
  get operatorPhones() { return phoneVariants(process.env.OPERATOR_PHONE || ""); },
  // Transcrição dos áudios do Juliano (OpenAI). Sem a chave, a Sara pede para mandar por texto.
  get openaiKey() { return process.env.OPENAI_API_KEY || ""; },
  // WhatsApp do financeiro (fechamentos). Vazio = usa o HANDOFF_PHONE.
  get financePhone() { return process.env.FINANCE_PHONE || process.env.HANDOFF_PHONE || ""; },
  // "test": só responde chats habilitados (TEST_PHONES, código de ativação ou /ia). "live": responde todos.
  get mode() { return process.env.SDR_MODE === "live" ? "live" : "test"; },
  // Inclui as duas formas de celular BR (com e sem o nono dígito), pois o WhatsApp às vezes manda sem o 9.
  get testPhones() {
    return (process.env.TEST_PHONES || "").split(",").flatMap(phoneVariants);
  },
  get activationCode() { return (process.env.ACTIVATION_CODE || "").trim().toLowerCase(); },
  // Leads do anúncio do Retiro: "1" = a IA responde. Vazio/0 = só salva no CRM (equipe atende).
  get trafficAutoreply() { return process.env.TRAFFIC_AUTOREPLY === "1"; },
  // Nome da atendente que a IA representa.
  get agentName() { return (process.env.AGENT_NAME || "Sara").trim(); },
  get debounceMs() { return Number(process.env.DEBOUNCE_MS ?? 8000); },
};
