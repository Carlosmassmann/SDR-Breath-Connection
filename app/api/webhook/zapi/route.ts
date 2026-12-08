import { gunzipSync } from "zlib";
import { after, NextRequest, NextResponse } from "next/server";
import { env } from "@/lib/env";
import { handleHumanOutbound, handleInbound } from "@/lib/handle-inbound";
import { normalizeWebhook, verifySignature } from "@/lib/zapi";

export const maxDuration = 60;

// Omni > Webhooks (da conexão ou da conta), evento MESSAGE_RECEIVED:
//   https://SEU-DOMINIO/api/webhook/zapi?secret=WEBHOOK_SECRET
export async function POST(req: NextRequest) {
  if (req.nextUrl.searchParams.get("secret") !== env.webhookSecret) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  // O Omni às vezes manda o corpo comprimido em gzip (bytes 1f 8b).
  const buf = Buffer.from(await req.arrayBuffer());
  const rawBody = (buf[0] === 0x1f && buf[1] === 0x8b ? gunzipSync(buf) : buf).toString("utf8");
  const idem = req.headers.get("x-idempotency-key");

  if (env.omniWebhookSecret) {
    const ok = verifySignature(rawBody, req.headers.get("x-webhook-signature"), idem);
    if (!ok) return NextResponse.json({ error: "bad signature" }, { status: 401 });
  }

  let json: unknown = null;
  try { json = JSON.parse(rawBody); } catch { /* ignora */ }

  const payload = normalizeWebhook(json, idem);
  if (process.env.DEBUG_WEBHOOK === "1") console.log("webhook raw:", rawBody);
  else {
    // Formato do evento sem o texto (para diagnosticar grupos e tipos novos).
    const m = (json as any)?.message;
    const shape = m && typeof m === "object"
      ? { ...m, contents: (m.contents ?? []).map((c: any) => ({ ...c, message: c?.message ? "[texto]" : undefined, caption: undefined })) }
      : json;
    console.log(`webhook ${payload ? "ok" : "ignorado"}:`, JSON.stringify(shape).slice(0, 1500));
  }
  if (!payload) return NextResponse.json({ ok: true, ignored: true });

  // Responde rápido e processa depois.
  after(async () => {
    try {
      if (payload.fromMe) {
        if (!payload.fromApi) await handleHumanOutbound(payload);
      } else {
        await handleInbound(payload);
      }
    } catch (e) {
      console.error("webhook error", e);
    }
  });

  return NextResponse.json({ ok: true });
}

export async function GET() {
  return NextResponse.json({ status: "Breath Connection SDR online" });
}
