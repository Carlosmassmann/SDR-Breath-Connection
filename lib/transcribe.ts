import { env } from "./env";

/**
 * Transcreve um áudio do WhatsApp (URL do Omni) com a API da OpenAI.
 * Retorna null se não houver chave configurada ou se falhar.
 */
export async function transcribeAudio(url: string | undefined): Promise<string | null> {
  if (!url || !env.openaiKey) return null;
  try {
    // A URL do Omni às vezes é pública, às vezes exige a Secret Key.
    let res = await fetch(url);
    if (res.status === 401 || res.status === 403) {
      res = await fetch(url, { headers: { Authorization: `Bearer ${env.omniSecretKey}` } });
    }
    if (!res.ok) throw new Error(`download do áudio falhou (${res.status})`);
    const type = res.headers.get("content-type") || "audio/ogg";
    const ext = type.includes("mpeg") ? "mp3" : type.includes("mp4") || type.includes("m4a") ? "m4a" : type.includes("wav") ? "wav" : "ogg";
    const audio = new Blob([await res.arrayBuffer()], { type });

    const form = new FormData();
    form.append("file", audio, `audio.${ext}`);
    form.append("model", process.env.TRANSCRIBE_MODEL || "whisper-1");
    form.append("language", "pt");
    // Vocabulário esperado: melhora nomes e comandos curtos ("ok", "pode mandar").
    form.append(
      "prompt",
      "Mensagem de voz em português do Brasil para a Sara, assistente da Breath Connection. " +
        "Pode conter: ok, pode mandar, continuar, assumo, retiro, Réveillon, Praia do Rosa, respiração, pousada, estacionamento.",
    );
    const tr = await fetch("https://api.openai.com/v1/audio/transcriptions", {
      method: "POST",
      headers: { Authorization: `Bearer ${env.openaiKey}` },
      body: form,
    });
    if (!tr.ok) throw new Error(`transcrição falhou (${tr.status}): ${(await tr.text()).slice(0, 200)}`);
    const data = (await tr.json()) as { text?: string };
    return data.text?.trim() || null;
  } catch (e) {
    console.error("transcribeAudio", e);
    return null;
  }
}
