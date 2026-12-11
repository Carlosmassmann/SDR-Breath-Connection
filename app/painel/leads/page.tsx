import Link from "next/link";
import { db, Conversation } from "@/lib/db";
import { fmtDateTime, fmtPhone, INTERESTS, label, LEAD_STATUS, STAGES } from "@/lib/labels";
import { CAMPAIGNS, SOURCES } from "@/lib/traffic";

type SP = { q?: string; stage?: string; status?: string; source?: string };

const statusColor: Record<string, string> = { ai: "green", human: "blue", optout: "red" };
const stageColor: Record<string, string> = {
  pronto_para_comprar: "amber",
  interessado: "green",
  aluno: "blue",
  descartado: "red",
};

export default async function LeadsPage({ searchParams }: { searchParams: Promise<SP> }) {
  const sp = await searchParams;
  const { data, error } = await db()
    .from("conversations")
    .select("*")
    .order("last_message_at", { ascending: false, nullsFirst: false })
    .limit(1000);
  if (error) return <p className="error">Erro ao carregar leads: {error.message}</p>;
  const all = (data ?? []) as Conversation[];

  const counts: Record<string, number> = {};
  for (const c of all) counts[c.stage] = (counts[c.stage] ?? 0) + 1;
  const withHuman = all.filter((c) => c.status === "human").length;

  const q = (sp.q ?? "").trim().toLowerCase();
  const rows = all.filter((c) => {
    if (sp.stage && c.stage !== sp.stage) return false;
    if (sp.status && c.status !== sp.status) return false;
    if (sp.source && c.source !== sp.source) return false;
    if (q) {
      const hay = [c.name, c.phone, c.email, c.city, c.interested_in, c.notes].join(" ").toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  const qs = (patch: Partial<SP>) => {
    const p = new URLSearchParams();
    const merged = { ...sp, ...patch };
    for (const [k, v] of Object.entries(merged)) if (v) p.set(k, v);
    const s = p.toString();
    return s ? `/painel/leads?${s}` : "/painel/leads";
  };

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Leads</h1>
          <p className="muted" style={{ margin: 0 }}>
            Todo mundo que falou com a IA no WhatsApp. A IA preenche nome, interesse e estágio sozinha.
          </p>
        </div>
      </div>

      <div className="stats">
        <Link className={`stat ${!sp.stage && !sp.status && !sp.source ? "active" : ""}`} href={qs({ stage: undefined, status: undefined, source: undefined })}>
          <b>{all.length}</b>
          <span>Total</span>
        </Link>
        {CAMPAIGNS.map((cp) => (
          <Link key={cp.source} className={`stat ${sp.source === cp.source ? "active" : ""}`} href={qs({ source: cp.source, stage: undefined, status: undefined })}>
            <b>{all.filter((c) => c.source === cp.source).length}</b>
            <span>{cp.label}</span>
          </Link>
        ))}
        <Link className={`stat ${sp.status === "human" ? "active" : ""}`} href={qs({ status: "human", stage: undefined, source: undefined })}>
          <b>{withHuman}</b>
          <span>Aguardando humano</span>
        </Link>
        {Object.entries(STAGES).map(([k, v]) => (
          <Link key={k} className={`stat ${sp.stage === k ? "active" : ""}`} href={qs({ stage: k, status: undefined, source: undefined })}>
            <b>{counts[k] ?? 0}</b>
            <span>{v}</span>
          </Link>
        ))}
      </div>

      <form className="filters" method="get">
        <input name="q" placeholder="Buscar nome, telefone, e-mail, cidade…" defaultValue={sp.q} />
        <select name="stage" defaultValue={sp.stage ?? ""}>
          <option value="">Todos os estágios</option>
          {Object.entries(STAGES).map(([k, v]) => (
            <option key={k} value={k}>{v}</option>
          ))}
        </select>
        <select name="status" defaultValue={sp.status ?? ""}>
          <option value="">Qualquer atendimento</option>
          {Object.entries(LEAD_STATUS).map(([k, v]) => (
            <option key={k} value={k}>{v}</option>
          ))}
        </select>
        <button className="btn" type="submit">Filtrar</button>
        {sp.source && <input type="hidden" name="source" value={sp.source} />}
        {(sp.q || sp.stage || sp.status || sp.source) && <Link className="btn ghost" href="/painel/leads">Limpar</Link>}
      </form>

      <div className="card table-card">
        {rows.length === 0 ? (
          <div className="empty">Nenhum lead {all.length ? "com esses filtros" : "ainda. Assim que alguém falar com a IA, aparece aqui"}.</div>
        ) : (
          <table>
            <thead>
              <tr>
                <th>Nome</th>
                <th>WhatsApp</th>
                <th>Interesse</th>
                <th>Estágio</th>
                <th>Atendimento</th>
                <th>Última mensagem</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((c) => (
                <tr key={c.id}>
                  <td>
                    <Link href={`/painel/leads/${c.id}`}><b>{c.name || "Sem nome"}</b></Link>
                    {c.source && <> <span className="badge amber">{SOURCES[c.source] ?? c.source}</span></>}
                    {c.city && <div className="muted small">{c.city}</div>}
                  </td>
                  <td>
                    <a href={`https://wa.me/${c.phone}`} target="_blank" rel="noreferrer">{fmtPhone(c.phone)}</a>
                  </td>
                  <td>
                    {label(INTERESTS, c.interest)}
                    {c.interested_in && <div className="muted small">{c.interested_in}</div>}
                  </td>
                  <td><span className={`badge ${stageColor[c.stage] ?? ""}`}>{label(STAGES, c.stage)}</span></td>
                  <td><span className={`badge ${statusColor[c.status] ?? ""}`}>{label(LEAD_STATUS, c.status)}</span></td>
                  <td className="muted">{fmtDateTime(c.last_message_at)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </>
  );
}
