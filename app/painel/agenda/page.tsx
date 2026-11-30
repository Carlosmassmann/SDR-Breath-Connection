import Link from "next/link";
import { listOfferings, MODALITIES, Offering, OFFERING_KINDS, OFFERING_STATUS, visibleOfferings } from "@/lib/catalog";
import { brl, fmtDate } from "@/lib/labels";
import { adjustSpots } from "../actions";

const statusColor: Record<string, string> = {
  aberto: "green",
  em_breve: "blue",
  esgotado: "red",
  rascunho: "",
  encerrado: "",
};

function Spots({ o }: { o: Offering }) {
  if (o.total_spots == null && o.spots_left == null) return <p className="muted small" style={{ margin: 0 }}>Sem limite de vagas cadastrado.</p>;
  const left = o.spots_left ?? o.total_spots ?? 0;
  const total = o.total_spots ?? left;
  const pct = total > 0 ? Math.round((left / total) * 100) : 0;
  const cls = left === 0 ? "zero" : total > 0 && left / total <= 0.25 ? "low" : "";
  const minus = adjustSpots.bind(null, o.id, -1);
  const plus = adjustSpots.bind(null, o.id, 1);
  return (
    <div className={`spots ${cls}`}>
      <form action={minus}><button className="btn icon" type="submit" title="Vendeu uma vaga" disabled={left === 0}>−</button></form>
      <b>{left}</b>
      <form action={plus}><button className="btn icon" type="submit" title="Liberou uma vaga" disabled={left >= total}>+</button></form>
      <div style={{ flex: 1 }}>
        <div className="small muted">vagas restantes de {total}</div>
        <div className="bar"><i style={{ width: `${pct}%` }} /></div>
      </div>
    </div>
  );
}

export default async function AgendaPage({ searchParams }: { searchParams: Promise<{ salvo?: string; ver?: string }> }) {
  const sp = await searchParams;
  let all: Offering[];
  try {
    all = await listOfferings();
  } catch (e) {
    return <p className="error">Erro ao carregar: {(e as Error).message}. Você já rodou o supabase/painel.sql?</p>;
  }
  const visibleIds = new Set(visibleOfferings(all).map((o) => o.id));
  const showAll = sp.ver === "todos";
  const list = showAll ? all : all.filter((o) => o.status !== "encerrado");

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Eventos e formações</h1>
          <p className="muted" style={{ margin: 0 }}>
            O que estiver aqui com status aberto, em breve ou esgotado a IA usa como fonte oficial de datas, valores, locais e vagas.
          </p>
        </div>
        <div className="row">
          <Link className="btn ghost" href={showAll ? "/painel/agenda" : "/painel/agenda?ver=todos"}>
            {showAll ? "Ocultar encerrados" : "Ver encerrados"}
          </Link>
          <Link className="btn primary" href="/painel/agenda/nova">+ Novo</Link>
        </div>
      </div>

      {sp.salvo && <div className="notice">Salvo. A IA passa a usar em até 1 minuto.</div>}

      {list.length === 0 ? (
        <div className="card empty">
          Nenhum evento ou formação cadastrado ainda. <Link href="/painel/agenda/nova">Cadastrar o primeiro</Link>
        </div>
      ) : (
        <div className="offer-grid">
          {list.map((o) => (
            <div key={o.id} className="card offer">
              <div className="row" style={{ justifyContent: "space-between" }}>
                <span className="muted small">{OFFERING_KINDS[o.kind]} · {MODALITIES[o.modality]}</span>
                <span className={`badge ${statusColor[o.status]}`}>{OFFERING_STATUS[o.status].replace(/ \(.*\)$/, "")}</span>
              </div>
              <h3>{o.title}</h3>
              <dl>
                <dt>Data</dt>
                <dd>{o.start_date ? `${fmtDate(o.start_date)}${o.end_date && o.end_date !== o.start_date ? ` a ${fmtDate(o.end_date)}` : ""}` : "A definir"}</dd>
                <dt>Local</dt>
                <dd>{[o.location, o.city].filter(Boolean).join(", ") || "—"}</dd>
                <dt>Valor</dt>
                <dd>{brl(o.price)}</dd>
              </dl>
              <Spots o={o} />
              {!visibleIds.has(o.id) && (
                <p className="small muted" style={{ margin: 0 }}>
                  {o.status === "rascunho" || o.status === "encerrado" ? "A IA não vê este item." : "Data já passou: a IA não oferece mais."}
                </p>
              )}
              <div className="actions">
                <Link className="btn small" href={`/painel/agenda/${o.id}`}>Editar</Link>
                {o.purchase_url && <a className="btn small ghost" href={o.purchase_url} target="_blank" rel="noreferrer">Link de compra ↗</a>}
              </div>
            </div>
          ))}
        </div>
      )}
    </>
  );
}
