import Link from "next/link";
import { notFound } from "next/navigation";
import { db, Conversation, StoredMessage } from "@/lib/db";
import { listOfferings } from "@/lib/catalog";
import { fmtDateTime, fmtPhone, INTERESTS, label, LEAD_STATUS, STAGES } from "@/lib/labels";
import { SOURCES } from "@/lib/traffic";
import { setLeadStatus, updateLead } from "../../actions";
import { SubmitButton } from "../../ui";

const roleName = { user: "Lead", assistant: "IA", human: "Equipe" } as const;

export default async function LeadPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ salvo?: string }>;
}) {
  const { id } = await params;
  const { salvo } = await searchParams;
  const { data } = await db().from("conversations").select("*").eq("id", id).maybeSingle();
  if (!data) notFound();
  const c = data as Conversation;

  const [{ data: msgs }, offerings] = await Promise.all([
    db()
      .from("messages")
      .select("id, role, content, zapi_message_id, created_at")
      .eq("conversation_id", id)
      .order("created_at", { ascending: true })
      .limit(500),
    listOfferings().catch(() => []),
  ]);
  const messages = (msgs ?? []) as StoredMessage[];

  const save = updateLead.bind(null, id);
  const toAi = setLeadStatus.bind(null, id, "ai");
  const toHuman = setLeadStatus.bind(null, id, "human");
  const toOptout = setLeadStatus.bind(null, id, "optout");

  return (
    <>
      <div className="page-head">
        <div>
          <Link href="/painel/leads" className="small">← Leads</Link>
          <h1>{c.name || "Sem nome"}</h1>
          <div className="row muted">
            <a href={`https://wa.me/${c.phone}`} target="_blank" rel="noreferrer">{fmtPhone(c.phone)}</a>
            <span>·</span>
            <span>Primeiro contato {fmtDateTime(c.created_at)}</span>
            {c.source && (
              <>
                <span>·</span>
                <span className="badge amber">Origem: {SOURCES[c.source] ?? c.source}</span>
              </>
            )}
          </div>
        </div>
        <div className="row">
          <span className={`badge ${c.status === "ai" ? "green" : c.status === "human" ? "blue" : "red"}`}>
            {label(LEAD_STATUS, c.status)}
          </span>
          {c.status !== "ai" && (
            <form action={toAi}><button className="btn small" type="submit">Devolver para a IA</button></form>
          )}
          {c.status === "ai" && (
            <form action={toHuman}><button className="btn small" type="submit">Assumir (pausar IA)</button></form>
          )}
          {c.status !== "optout" && (
            <form action={toOptout}><button className="btn small danger" type="submit">Tirar da lista</button></form>
          )}
        </div>
      </div>

      {salvo && <div className="notice">Lead atualizado.</div>}

      <div className="split">
        <form action={save} className="card stack">
          <h2>Dados do lead</h2>
          <label>Nome<input name="name" defaultValue={c.name ?? ""} /></label>
          <label>E-mail<input name="email" type="email" defaultValue={c.email ?? ""} /></label>
          <label>Cidade<input name="city" defaultValue={c.city ?? ""} /></label>
          <div className="grid-2">
            <label>
              Estágio
              <select name="stage" defaultValue={c.stage}>
                {Object.entries(STAGES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
            </label>
            <label>
              Interesse
              <select name="interest" defaultValue={c.interest ?? ""}>
                <option value="">—</option>
                {Object.entries(INTERESTS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
            </label>
          </div>
          <label>
            Evento / formação de interesse
            <input name="interested_in" list="offerings" defaultValue={c.interested_in ?? ""} />
            <datalist id="offerings">
              {offerings.map((o) => <option key={o.id} value={o.title} />)}
            </datalist>
          </label>
          <label>
            Observações
            <textarea name="notes" defaultValue={c.notes ?? ""} rows={5} />
          </label>
          <SubmitButton>Salvar</SubmitButton>
        </form>

        <div className="card">
          <h2>Conversa no WhatsApp</h2>
          {messages.length === 0 ? (
            <div className="empty">Sem mensagens.</div>
          ) : (
            <div className="chat">
              {messages.map((m) => (
                <div key={m.id} className={`bubble ${m.role}`}>
                  {m.content}
                  <span className="meta">{roleName[m.role]} · {fmtDateTime(m.created_at)}</span>
                </div>
              ))}
            </div>
          )}
          <p className="muted small" style={{ marginBottom: 0 }}>
            Para responder, use o WhatsApp da Breath Connection. Quando alguém da equipe responde por lá, a IA pausa nessa conversa.
          </p>
        </div>
      </div>
    </>
  );
}
