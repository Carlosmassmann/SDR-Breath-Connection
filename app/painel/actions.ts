"use server";

import { cookies } from "next/headers";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireAuth, SESSION_COOKIE } from "@/lib/auth";
import { db, enableBot, setStatus } from "@/lib/db";
import { pauseSara, resumeSara } from "@/lib/guard";
import { closeOpenTickets } from "@/lib/tickets";
import { DOC_CATEGORIES, MODALITIES, OFFERING_KINDS, OFFERING_STATUS } from "@/lib/catalog";

const str = (f: FormData, k: string) => {
  const v = String(f.get(k) ?? "").trim();
  return v === "" ? null : v;
};
const int = (f: FormData, k: string) => {
  const v = str(f, k);
  if (v == null) return null;
  const n = parseInt(v.replace(/\D/g, ""), 10);
  return Number.isFinite(n) ? n : null;
};
/** Aceita "1497", "1.497,50", "1497.50", "R$ 1.497". */
const money = (f: FormData, k: string) => {
  let v = str(f, k);
  if (v == null) return null;
  v = v.replace(/[R$\s]/g, "");
  if (v.includes(",")) v = v.replace(/\./g, "").replace(",", ".");
  else if (/^\d{1,3}(\.\d{3})+$/.test(v)) v = v.replace(/\./g, "");
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};
const oneOf = <T extends Record<string, string>>(obj: T, v: string | null, fallback: keyof T) =>
  (v && v in obj ? v : fallback) as keyof T;

export async function logout() {
  (await cookies()).delete(SESSION_COOKIE);
  redirect("/login");
}

/* ---------------- Sara (pausa geral) ---------------- */

export async function pauseSaraAction() {
  await requireAuth();
  await pauseSara("Pausada manualmente pelo painel");
  revalidatePath("/painel", "layout");
}

export async function resumeSaraAction() {
  await requireAuth();
  await resumeSara();
  revalidatePath("/painel", "layout");
}

/* ---------------- Leads ---------------- */

export async function updateLead(id: string, f: FormData) {
  await requireAuth();
  const { error } = await db()
    .from("conversations")
    .update({
      name: str(f, "name"),
      email: str(f, "email")?.toLowerCase() ?? null,
      city: str(f, "city"),
      stage: str(f, "stage") ?? "novo",
      interest: str(f, "interest"),
      interested_in: str(f, "interested_in"),
      notes: str(f, "notes"),
      updated_at: new Date().toISOString(),
    })
    .eq("id", id);
  if (error) throw error;
  revalidatePath(`/painel/leads/${id}`);
  redirect(`/painel/leads/${id}?salvo=1`);
}

export async function setLeadStatus(id: string, status: "ai" | "human" | "optout") {
  await requireAuth();
  if (status === "ai") {
    await enableBot(id);
    await closeOpenTickets(id, "humano");
  }
  else await setStatus(id, status);
  revalidatePath(`/painel/leads/${id}`);
}

/* ---------------- Agenda ---------------- */

function offeringFromForm(f: FormData) {
  const total = int(f, "total_spots");
  const left = int(f, "spots_left");
  return {
    kind: oneOf(OFFERING_KINDS, str(f, "kind"), "evento"),
    title: str(f, "title") ?? "Sem título",
    status: oneOf(OFFERING_STATUS, str(f, "status"), "rascunho"),
    modality: oneOf(MODALITIES, str(f, "modality"), "presencial"),
    start_date: str(f, "start_date"),
    end_date: str(f, "end_date"),
    schedule: str(f, "schedule"),
    location: str(f, "location"),
    city: str(f, "city"),
    price: money(f, "price"),
    price_notes: str(f, "price_notes"),
    total_spots: total,
    spots_left: left ?? total,
    purchase_url: str(f, "purchase_url"),
    description: str(f, "description"),
    ai_notes: str(f, "ai_notes"),
    welcome_message: str(f, "welcome_message"),
    welcome_pdf_url: str(f, "welcome_pdf_url"),
    welcome_pdf_name: str(f, "welcome_pdf_name"),
    updated_at: new Date().toISOString(),
  };
}

/** URL assinada para o navegador subir o PDF direto no Storage (sem passar pelo limite da Vercel). */
export async function createPdfUploadUrl(fileName: string) {
  await requireAuth();
  const base = fileName
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\.pdf$/i, "")
    .replace(/[^a-zA-Z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .toLowerCase()
    .slice(0, 60) || "material";
  const path = `ofertas/${Date.now()}-${base}.pdf`;
  const bucket = db().storage.from("materiais");
  const { data, error } = await bucket.createSignedUploadUrl(path);
  if (error || !data) throw new Error(error?.message ?? "Falha ao preparar upload");
  return { signedUrl: data.signedUrl, publicUrl: bucket.getPublicUrl(path).data.publicUrl };
}

export async function saveOffering(id: string | null, f: FormData) {
  await requireAuth();
  const row = offeringFromForm(f);
  if (id) {
    const { error } = await db().from("offerings").update(row).eq("id", id);
    if (error) throw error;
  } else {
    const { error } = await db().from("offerings").insert(row);
    if (error) throw error;
  }
  revalidatePath("/painel/agenda");
  redirect("/painel/agenda?salvo=1");
}

export async function adjustSpots(id: string, delta: number) {
  await requireAuth();
  const { data, error } = await db().from("offerings").select("spots_left,total_spots,status").eq("id", id).single();
  if (error) throw error;
  const cur = data.spots_left ?? data.total_spots ?? 0;
  let next = Math.max(0, cur + delta);
  if (data.total_spots != null) next = Math.min(next, data.total_spots);
  const patch: Record<string, unknown> = { spots_left: next, updated_at: new Date().toISOString() };
  if (next === 0 && data.status === "aberto") patch.status = "esgotado";
  if (next > 0 && data.status === "esgotado") patch.status = "aberto";
  await db().from("offerings").update(patch).eq("id", id);
  revalidatePath("/painel/agenda");
}

export async function deleteOffering(id: string) {
  await requireAuth();
  await db().from("offerings").delete().eq("id", id);
  revalidatePath("/painel/agenda");
  redirect("/painel/agenda");
}

/* ---------------- Acervo ---------------- */

function docFromForm(f: FormData) {
  return {
    title: str(f, "title") ?? "Sem título",
    category: oneOf(DOC_CATEGORIES, str(f, "category"), "outro"),
    offering_id: str(f, "offering_id"),
    content: String(f.get("content") ?? "").trim(),
    active: f.get("active") === "on",
    updated_at: new Date().toISOString(),
  };
}

export async function saveDoc(id: string | null, f: FormData) {
  await requireAuth();
  const row = docFromForm(f);
  if (id) {
    const { error } = await db().from("knowledge_docs").update(row).eq("id", id);
    if (error) throw error;
  } else {
    const { error } = await db().from("knowledge_docs").insert(row);
    if (error) throw error;
  }
  revalidatePath("/painel/acervo");
  redirect("/painel/acervo?salvo=1");
}

/** Sobe vários .txt/.md de uma vez; cada arquivo vira um item do acervo. */
export async function uploadDocs(f: FormData) {
  await requireAuth();
  const category = oneOf(DOC_CATEGORIES, str(f, "category"), "outro");
  const offering_id = str(f, "offering_id");
  const files = f.getAll("files").filter((x): x is File => x instanceof File && x.size > 0);
  const rows = [];
  for (const file of files) {
    if (!/\.(txt|md|markdown|csv|srt|vtt)$/i.test(file.name)) continue;
    let text = await file.text();
    if (/\.(srt|vtt)$/i.test(file.name)) {
      // Legenda: remove numeração e marcações de tempo.
      text = text
        .split(/\r?\n/)
        .filter((l) => l.trim() && !/^\d+$/.test(l.trim()) && !/-->/.test(l) && !/^WEBVTT/.test(l))
        .join(" ");
    }
    rows.push({
      title: file.name.replace(/\.[^.]+$/, "").replace(/[_-]+/g, " "),
      category,
      offering_id,
      content: text.trim(),
      active: true,
    });
  }
  if (rows.length) {
    const { error } = await db().from("knowledge_docs").insert(rows);
    if (error) throw error;
  }
  revalidatePath("/painel/acervo");
  redirect(`/painel/acervo?enviados=${rows.length}&ignorados=${files.length - rows.length}`);
}

export async function toggleDoc(id: string, active: boolean) {
  await requireAuth();
  await db().from("knowledge_docs").update({ active, updated_at: new Date().toISOString() }).eq("id", id);
  revalidatePath("/painel/acervo");
}

export async function deleteDoc(id: string) {
  await requireAuth();
  await db().from("knowledge_docs").delete().eq("id", id);
  revalidatePath("/painel/acervo");
  redirect("/painel/acervo");
}
