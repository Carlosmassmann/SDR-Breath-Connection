// Migra a base estática (lib/knowledge.ts) para o Acervo e cadastra o Retiro Réveillon na agenda.
// Rode uma vez, depois do supabase/painel.sql:
//   node --env-file=.env.local scripts/seed-painel.mjs
import { readFileSync } from "fs";
import { createClient } from "@supabase/supabase-js";

const s = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, {
  auth: { persistSession: false },
});

const { count } = await s.from("knowledge_docs").select("id", { count: "exact", head: true });
if (count) {
  console.log(`Acervo já tem ${count} itens; nada a fazer.`);
  process.exit(0);
}

const src = readFileSync(new URL("../lib/knowledge.ts", import.meta.url), "utf8");
const body = src.split("export const KNOWLEDGE = `")[1].split("`.trim()")[0];
const sections = body
  .split(/^# /m)
  .map((x) => x.trim())
  .filter(Boolean)
  .map((x) => {
    const [title, ...rest] = x.split("\n");
    return { title: title.trim(), content: rest.join("\n").trim() };
  });

const catFor = (t) =>
  /marca/i.test(t) ? "marca" : /curso|plano|black/i.test(t) ? "produto" : /suporte|regra/i.test(t) ? "regras" : "outro";

let retiro = null;
const docs = [];
for (const sec of sections) {
  if (/retiro/i.test(sec.title)) {
    retiro = sec;
    continue;
  }
  docs.push({ title: sec.title, category: catFor(sec.title), content: sec.content, active: true });
}

if (retiro) {
  const { data: o, error } = await s
    .from("offerings")
    .insert({
      kind: "retiro",
      title: "Retiro Réveillon Breath Connection",
      status: "aberto",
      modality: "presencial",
      start_date: "2026-12-28",
      end_date: "2027-01-01",
      city: "Praia do Rosa, Imbituba/SC",
      total_spots: 12,
      spots_left: null,
      description: "Retiro de Réveillon de imersão em respiração. Edição anterior: outubro (22 a 25), no Mevlana Garden.",
      ai_notes:
        "Qualifique (nome, cidade, se já praticou respiração, se vai sozinho(a) ou acompanhado(a)) e passe para um humano fechar a inscrição. Valor, inclusos, hospedagem e programação: ainda não cadastrados, não informe.",
    })
    .select("id")
    .single();
  if (error) throw error;
  console.log("Agenda: Retiro Réveillon cadastrado (confira valor e vagas restantes no painel).");
  docs.push({
    title: "Retiro Réveillon (texto original)",
    category: "evento",
    offering_id: o.id,
    content: retiro.content,
    active: false, // a agenda já cobre; fica guardado como referência
  });
}

const { error } = await s.from("knowledge_docs").insert(docs);
if (error) throw error;
console.log(`Acervo: ${docs.length} itens criados a partir de lib/knowledge.ts.`);
