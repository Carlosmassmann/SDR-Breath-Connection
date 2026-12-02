import Anthropic from "@anthropic-ai/sdk";
import { after, NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { env } from "@/lib/env";
import { systemBlocks } from "@/lib/prompt";

export const maxDuration = 60;

// Diagnóstico (não envia mensagens). GET /api/diag?secret=WEBHOOK_SECRET[&after=<conversation_id>]
export async function GET(req: NextRequest) {
  if (req.nextUrl.searchParams.get("secret") !== env.webhookSecret) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  const out: Record<string, unknown> = {};
  const vars = [
    "OMNI_CHANNEL_ID", "OMNI_SECRET_KEY", "OMNI_CHANNEL_TOKEN", "ANTHROPIC_API_KEY", "ANTHROPIC_MODEL",
    "SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY", "SDR_MODE", "TEST_PHONES", "DEBOUNCE_MS", "TRAFFIC_AUTOREPLY",
  ];
  out.env = Object.fromEntries(vars.map((k) => [k, process.env[k] ? `ok (${process.env[k]!.length})` : "VAZIA"]));
  out.model = env.model;
  out.region = process.env.VERCEL_REGION ?? null;

  let t = Date.now();
  try {
    const { count, error } = await db().from("conversations").select("id", { count: "exact", head: true });
    out.db = error ? `ERRO ${error.message}` : `ok (${count} conversas, ${Date.now() - t}ms)`;
  } catch (e) { out.db = `ERRO ${(e as Error).message}`; }

  t = Date.now();
  let system: Awaited<ReturnType<typeof systemBlocks>> | null = null;
  try {
    system = await systemBlocks();
    out.prompt = `ok (${system.map((b) => b.text.length).join(" + ")} car., ${Date.now() - t}ms)`;
  } catch (e) { out.prompt = `ERRO ${(e as Error).message}`; }

  t = Date.now();
  try {
    const r = await new Anthropic({ apiKey: env.anthropicKey }).messages.create({
      model: env.model,
      max_tokens: 30,
      system: system ?? undefined,
      messages: [{ role: "user", content: "Responda só: ok" }],
    });
    out.claude = `ok (${Date.now() - t}ms): ${r.content.map((b) => (b.type === "text" ? b.text : b.type)).join(" ")}`;
  } catch (e) { out.claude = `ERRO ${(e as Error).message}`; }

  // Mede quanto tempo o after() sobrevive: grava updated_at da conversa em 5s, 15s, 30s e 50s.
  const convId = req.nextUrl.searchParams.get("after");
  if (convId) {
    const t0 = Date.now();
    after(async () => {
      for (const s of [5, 15, 30, 50]) {
        await new Promise((r) => setTimeout(r, s * 1000 - (Date.now() - t0)));
        await db().from("conversations").update({ updated_at: new Date().toISOString() }).eq("id", convId);
        console.log(`[diag] after vivo em ${s}s`);
      }
    });
    out.after = `agendado (marca updated_at em 5/15/30/50s) a partir de ${new Date(t0).toISOString()}`;
  }
  return NextResponse.json(out);
}
